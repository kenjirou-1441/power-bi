# Power BI Desktop のローカルモデルに DAX クエリを投げ、結果を JSON で書き出す。
# 使い方: powershell -NoProfile -File dax-query.ps1 -QueryFile q.json -OutFile out.json
#   q.json : [{ "id": "...", "dax": "EVALUATE ..." }, ...]
#   out.json: { "port": 12345, "results": { "<id>": { "columns": [...], "rows": [[...], ...] } } }
param(
  [Parameter(Mandatory)][string]$QueryFile,
  [Parameter(Mandatory)][string]$OutFile,
  [int]$Port = 0
)
$ErrorActionPreference = 'Stop'

$pkg = Get-AppxPackage -Name 'Microsoft.MicrosoftPowerBIDesktop' -ErrorAction SilentlyContinue | Select-Object -First 1
$dll = $null
if ($pkg) { $dll = Join-Path $pkg.InstallLocation 'bin\Microsoft.PowerBI.AdomdClient.dll' }
if (-not $dll -or -not (Test-Path $dll)) {
  $dll = Get-ChildItem 'C:\Program Files\Microsoft Power BI Desktop\bin' -Filter 'Microsoft.PowerBI.AdomdClient.dll' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $dll) { throw 'Microsoft.PowerBI.AdomdClient.dll が見つかりません（Power BI Desktop 未インストール?）' }
[void][System.Reflection.Assembly]::LoadFrom($dll)

function Open-Conn([int]$p) {
  $c = New-Object Microsoft.AnalysisServices.AdomdClient.AdomdConnection("Data Source=localhost:$p")
  $c.Open()
  # このプロジェクトのモデルか確認する（別の Desktop モデルを誤って検証しない）
  $cmd = $c.CreateCommand(); $cmd.CommandText = "EVALUATE ROW(""n"", COUNTROWS('売上'))"
  $r = $cmd.ExecuteReader(); [void]$r.Read(); $r.Close()
  return $c
}

$conn = $null
if ($Port -gt 0) { $conn = Open-Conn $Port }
else {
  $ports = Get-Process msmdsrv -ErrorAction SilentlyContinue | ForEach-Object {
    Get-NetTCPConnection -OwningProcess $_.Id -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -eq '127.0.0.1' } | Select-Object -ExpandProperty LocalPort
  }
  foreach ($p in $ports) { try { $conn = Open-Conn $p; $Port = $p; break } catch { } }
}
if (-not $conn) { throw 'Power BI Desktop で sample.pbip を開いた状態で実行してください（接続できるモデルが見つかりません）' }

$queries = Get-Content $QueryFile -Raw -Encoding UTF8 | ConvertFrom-Json
$results = [ordered]@{}
foreach ($q in $queries) {
  $cmd = $conn.CreateCommand(); $cmd.CommandText = $q.dax
  $r = $cmd.ExecuteReader()
  $cols = @(for ($i = 0; $i -lt $r.FieldCount; $i++) { $r.GetName($i) })
  $rows = New-Object System.Collections.ArrayList
  while ($r.Read()) {
    $row = @(for ($i = 0; $i -lt $r.FieldCount; $i++) {
      $v = $r.GetValue($i)
      if ($v -is [System.DBNull]) { $null } elseif ($v -is [decimal]) { [double]$v } elseif ($v -is [datetime]) { $v.ToString('yyyy-MM-dd') } else { $v }
    })
    [void]$rows.Add($row)
  }
  $r.Close()
  $results[$q.id] = @{ columns = $cols; rows = $rows }
}
$conn.Close()
$json = @{ port = $Port; results = $results } | ConvertTo-Json -Depth 8 -Compress
[System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding($false)))
