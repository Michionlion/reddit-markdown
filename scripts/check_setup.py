"""Exercise a fresh install from the ZIP on a disposable CI runner."""

import json
import os
import platform
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZipFile

from package import build

HOST = "com.reddit_markdown.bridge"
ID = "a" * 32
WINDOWS = platform.system() == "Windows"


def manifest_path(home):
    if WINDOWS:
        import winreg

        key = r"Software\Google\Chrome\NativeMessagingHosts" + "\\" + HOST
        try:
            value = winreg.QueryValue(winreg.HKEY_CURRENT_USER, key)
            return Path(value) if value else None
        except FileNotFoundError:
            return None
    if platform.system() == "Darwin":
        base = home / "Library/Application Support/Google/Chrome"
    else:
        base = home / ".config/google-chrome"
    return base / "NativeMessagingHosts" / (HOST + ".json")


def frame(message):
    data = json.dumps(message).encode()
    return len(data).to_bytes(4, "little") + data


def receive(stream):
    size = int.from_bytes(stream.read(4), "little")
    assert 0 < size < 1024 * 1024
    return json.loads(stream.read(size))


def stub_codex(home, env):
    # Capture the registration command without needing a Codex account.
    capture = home / "registration.txt"
    env.update(PATH=str(home) + os.pathsep + env["PATH"], CAPTURE=str(capture))
    if WINDOWS:
        (home / "codex.cmd").write_text(
            '@echo off\n(for %%i in (%*) do @echo %%~i) > "%CAPTURE%"\n'
        )
    else:
        stub = home / "codex"
        stub.write_text('#!/bin/sh\nprintf "%s\\n" "$@" > "$CAPTURE"\n')
        stub.chmod(0o700)
    return capture


def test_bridge(home, env, root, manifest):
    origin = f"chrome-extension://{ID}/"
    assert manifest["allowed_origins"] == [origin]
    pipes = dict(stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env)
    with subprocess.Popen([manifest["path"], origin], cwd=root, **pipes) as host:
        host.stdin.write(frame({"type": "probe"}))
        host.stdin.flush()
        config = receive(host.stdout)["config"]
        # On macOS Node resolves /var to /private/var for imported modules.
        server_path = Path(config["args"][0]).resolve(strict=True)
        assert server_path.is_relative_to(home.resolve(strict=True)), server_path
        registered = Path(env["CAPTURE"]).read_text().splitlines()
        assert registered[:-1] == ["mcp", "add", "reddit-markdown", "--", config["command"]], registered
        assert server_path.samefile(registered[-1]), registered
        host.stdin.write(frame({"type": "start"}))
        host.stdin.flush()
        assert receive(host.stdout)["ready"]

        with subprocess.Popen([config["command"], *config["args"]], **pipes) as server:
            def send(method, params, request_id=None):
                message = {"jsonrpc": "2.0", "method": method, "params": params}
                if request_id is not None:
                    message["id"] = request_id
                server.stdin.write(json.dumps(message).encode() + b"\n")
                server.stdin.flush()

            send("initialize", {
                "protocolVersion": "2025-11-25",
                "capabilities": {},
                "clientInfo": {"name": "smoke", "version": "1"},
            }, 1)
            response = json.loads(server.stdout.readline())
            assert response["result"]["serverInfo"]["name"] == "reddit-markdown"
            send("notifications/initialized", {})
            send("tools/call", {"name": "reddit_status", "arguments": {}}, 2)
            message = receive(host.stdout)
            assert message["command"]["name"] == "reddit_status"
            host.stdin.write(frame({"id": message["id"], "data": {"mode": "automatic"}}))
            host.stdin.flush()
            response = json.loads(server.stdout.readline())
            assert json.loads(response["result"]["content"][0]["text"])["mode"] == "automatic"


def check(home):
    if WINDOWS and manifest_path(home) is not None:
        raise RuntimeError("This check needs a fresh Windows runner without a registered host")
    env = dict(
        os.environ, HOME=str(home), XDG_CONFIG_HOME=str(home / ".config"),
        LOCALAPPDATA=str(home / "AppData/Local"),
    )
    output = home / "download.zip"
    build("v1.2.0", output)
    with ZipFile(output) as package:
        package.extractall(home)
    root = home / "RedditMarkdown"
    setup = ["node", "mcp/setup.mjs"]
    stub_codex(home, env)
    try:
        subprocess.run([*setup, ID, "--codex"], env=env, cwd=root, check=True)
        manifest = json.loads(manifest_path(home).read_text(encoding="utf-8"))
        test_bridge(home, env, root, manifest)
    finally:
        subprocess.run([*setup, "--unregister"], env=env, cwd=root, check=True)
    registration = manifest_path(home)
    assert registration is None or not registration.exists()
    print("Fresh install, native handshake, MCP status and unregister passed.")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="reddit setup ") as tmp:
        check(Path(tmp))
