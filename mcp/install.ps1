[CmdletBinding()]
param(
    [ValidatePattern('^[a-p]{32}$')]
    [string]$ExtensionId,
    [switch]$Unregister
)

$ErrorActionPreference = 'Stop'
$hostName = 'com.reddit_markdown.bridge'
$folder = Join-Path $env:LOCALAPPDATA 'Programs\RedditMarkdownMCP'
$manifest = Join-Path $folder 'host.json'
$key = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$hostName"

if (Test-Path -LiteralPath $key) {
    $existing = (Get-Item -LiteralPath $key).GetValue('')
    if ($existing -ne $manifest) {
        throw 'The native host name is already registered to a different application.'
    }
}

if ($Unregister) {
    if (Test-Path -LiteralPath $key) {
        Remove-Item -LiteralPath $key -ErrorAction Stop
    }
    Write-Output 'Chrome registration removed. Stop any running MCP clients before removing the helper folder.'
    return
}

if (!$ExtensionId) { throw 'Supply the extension ID from the Local MCP setup panel.' }
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
if ([int](& $node -p 'parseInt(process.versions.node)') -lt 22) {
    throw 'Install Node.js 22 or newer.'
}
$npm = (Get-Command npm.cmd -CommandType Application | Select-Object -First 1).Source
New-Item -ItemType Directory -Path $folder -Force | Out-Null
foreach ($name in 'native.js','ipc.js','server.js','package.json','package-lock.json') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $folder -Force
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot '..\LICENSE') -Destination $folder -Force
& $npm ci --prefix $folder --omit=dev --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'MCP dependency installation failed.' }

$launcher = Join-Path $folder 'launch.cmd'
$line = '"{0}" "%~dp0native.js" %*' -f $node
Set-Content -LiteralPath $launcher -Value @('@echo off', $line) -Encoding ascii
$registration = @{
    name = $hostName
    description = 'Reddit Markdown local agent bridge'
    path = $launcher
    type = 'stdio'
    allowed_origins = @("chrome-extension://$ExtensionId/")
}
[IO.File]::WriteAllText($manifest, ($registration | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
New-Item -Path $key -Force | Out-Null
Set-Item -LiteralPath $key -Value $manifest
Write-Output 'Chrome native messaging host registered for this Windows user.'
Write-Output ('MCP server command: "{0}" "{1}"' -f $node,(Join-Path $folder 'server.js'))
