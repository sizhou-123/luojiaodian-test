param([Parameter(ValueFromRemainingArguments=$true)][string[]]$WranglerArgs)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path -Parent $PSScriptRoot
$expectedRoot=[string]::Concat('E:\',[char]0x9AD8,[char]0x5FB7)
if((Resolve-Path -LiteralPath $projectRoot).Path -ne $expectedRoot){throw 'Run inside the designated project workspace'}
Set-Location -LiteralPath $projectRoot
$env:XDG_CONFIG_HOME=Join-Path $projectRoot '.runtime\cloudflare-config'
$env:WRANGLER_LOG_PATH=Join-Path $projectRoot '.runtime\wrangler-logs'
$env:WRANGLER_CACHE_DIR=Join-Path $projectRoot '.runtime\wrangler-cache'
$env:MINIFLARE_CACHE_DIR=Join-Path $projectRoot '.runtime\miniflare-cache'
$env:WRANGLER_SEND_METRICS='false'
$env:WRANGLER_SEND_ERROR_REPORTS='false'
$env:WRANGLER_LOG_SANITIZE='true'
$env:TEMP=Join-Path $projectRoot '.runtime\tmp'
$env:TMP=$env:TEMP
$env:CI='true'
if(netstat -ano | Select-String -Pattern '127\.0\.0\.1:7888\s+.*LISTENING'){
 $env:HTTP_PROXY='http://127.0.0.1:7888'
 $env:HTTPS_PROXY='http://127.0.0.1:7888'
 $env:NO_PROXY='127.0.0.1,localhost'
}
New-Item -ItemType Directory -Path $env:TEMP,$env:XDG_CONFIG_HOME -Force | Out-Null
& node (Join-Path $projectRoot 'node_modules\wrangler\bin\wrangler.js') @WranglerArgs
exit $LASTEXITCODE
