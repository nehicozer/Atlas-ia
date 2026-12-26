$ErrorActionPreference = 'Stop'
$folder = Split-Path -Parent $MyInvocation.MyCommand.Path
$downloads = Join-Path $env:USERPROFILE 'Downloads'
$zip = Get-ChildItem -LiteralPath $downloads -Filter 'Atlas-IA-MVP*.zip' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $zip) { Write-Host 'Nenhum Atlas-IA-MVP*.zip encontrado em Downloads.'; exit 1 }
$temp = Join-Path $env:TEMP ('atlas-update-' + [guid]::NewGuid().ToString('N'))
try {
  New-Item -ItemType Directory -Path $temp | Out-Null
  Expand-Archive -LiteralPath $zip.FullName -DestinationPath $temp -Force
  $src = Join-Path $temp 'atlas'
  if (-not (Test-Path (Join-Path $src 'package.json'))) { throw 'Pacote invalido: pasta atlas nao encontrada.' }
  $files = @('package.json','server.js','app.js','index.html','style.css','router.js','test.js','Abrir-Atlas.bat','Atualizar-Atlas.ps1','Atualizar-Atlas.bat','LEIA-ME.txt','PLANO-DO-PROJETO.md')
  foreach ($name in $files) {
    $from = Join-Path $src $name
    if (Test-Path -LiteralPath $from) { Copy-Item -LiteralPath $from -Destination (Join-Path $folder $name) -Force }
  }
  Write-Host ('Atualizacao aplicada de: ' + $zip.Name)
  Write-Host 'A pasta dados foi preservada.'
  Write-Host 'Feche o servidor anterior, inicie Abrir-Atlas.bat e pressione F5 no navegador.'
} catch { Write-Host ('Falha na atualizacao: ' + $_.Exception.Message); exit 1 }
finally { if (Test-Path $temp) { Remove-Item -LiteralPath $temp -Recurse -Force } }
