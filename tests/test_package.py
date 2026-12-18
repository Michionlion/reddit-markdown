import json
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from scripts.package import ROOT, build, versioned_manifest


class PackageTests(unittest.TestCase):
    def test_archive_has_extension_and_license_in_one_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "RedditMarkdown.zip"
            manifest = ROOT / "extension" / "manifest.json"
            original = manifest.read_bytes()
            build("v2.3.4", output)

            with ZipFile(output) as archive:
                folder = "RedditMarkdown/"
                self.assertEqual(archive.read(folder + "LICENSE"), (ROOT / "LICENSE").read_bytes())
                packaged = json.loads(archive.read(folder + "manifest.json"))
                self.assertEqual(packaged, {**json.loads(original), "version": "2.3.4"})
                self.assertEqual(archive.read(folder + "post.js"), (manifest.parent / "post.js").read_bytes())
                self.assertTrue(all(name.startswith(folder) for name in archive.namelist()))
                self.assertFalse(any("tests/" in name or ".github/" in name for name in archive.namelist()))
            self.assertEqual(manifest.read_bytes(), original)

    def test_numeric_and_prerelease_tags(self):
        source = b'{"version": "1.0.1"}'
        self.assertEqual(versioned_manifest(source, "1.0.1"), source)
        self.assertEqual(
            json.loads(versioned_manifest(source, "v2.0.0-rc.1")),
            {"version": "2.0.0", "version_name": "2.0.0-rc.1"},
        )

    def test_rejects_invalid_chrome_versions(self):
        for tag in ("latest", "v0.0.0", "v1.02.3", "v1.2.65536", "1.2.3.4.5"):
            with self.subTest(tag=tag), self.assertRaises(ValueError):
                versioned_manifest(b"{}", tag)
