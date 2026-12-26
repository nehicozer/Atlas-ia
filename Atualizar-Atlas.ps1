$ErrorActionPreference = 'Stop'
$folder = Split-Path -Parent $MyInvocation.MyCommand.Path
$downloads = Join-Path $env:USERPROFILE 'Downloads'
$zip = Get-ChildItem -LiteralPath $downloads -Filter '*.zip' -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^Atlas-IA-(MVP|main).*\.zip$' } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $zip) { Write-Host 'Nenhum ZIP do Atlas (Atlas-IA-MVP ou Atlas-ia-main) encontrado em Downloads.'; exit 1 }
$temp = Join-Path $env:TEMP ('atlas-update-' + [guid]::NewGuid().ToString('N'))
try {
  New-Item -ItemType Directory -Path $temp | Out-Null
  Expand-Archive -LiteralPath $zip.FullName -DestinationPath $temp -Force
  # 'atlas' = pacote MVP; 'Atlas-ia-main' = botao Download ZIP do GitHub
  $src = @('atlas','Atlas-ia-main') | ForEach-Object { Join-Path $temp $_ } | Where-Object { Test-Path (Join-Path $_ 'package.json') } | Select-Object -First 1
  if (-not $src) { throw 'Pacote invalido: pasta do Atlas nao encontrada.' }
  $files = @('package.json','server.js','app.js','index.html','style.css','router.js','test.js','Abrir-Atlas.bat','Atualizar-Atlas.ps1','Atualizar-Atlas.bat','LEIA-ME.txt','PLANO-DO-PROJETO.md','README.md','.gitignore')
  foreach ($name in $files) {
    $from = Join-Path $src $name
    if (Test-Path -LiteralPath $from) { Copy-Item -LiteralPath $from -Destination (Join-Path $folder $name) -Force }
  }
  Write-Host ('Atualizacao aplicada de: ' + $zip.Name)
  Write-Host 'A pasta dados foi preservada.'
  Write-Host 'Feche o servidor anterior, inicie Abrir-Atlas.bat e pressione F5 no navegador.'
} catch { Write-Host ('Falha na atualizacao: ' + $_.Exception.Message); exit 1 }
finally { if (Test-Path $temp) { Remove-Item -LiteralPath $temp -Recurse -Force } }
