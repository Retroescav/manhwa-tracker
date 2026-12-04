param(
  [string]$CsvPath = 'importacao-supabase-pronta.local.csv',
  [string]$OutputPath = 'catalog.local.json'
)

$rows = @(Import-Csv -LiteralPath $CsvPath -Encoding UTF8 | Where-Object MangaUpdatesID)
$catalog = [ordered]@{}
if (Test-Path -LiteralPath $OutputPath) {
  $existing = Get-Content -Raw -Encoding UTF8 -LiteralPath $OutputPath | ConvertFrom-Json
  foreach ($record in $existing) { $catalog[[string]$record.id] = $record }
}
foreach ($row in $rows) {
  $id = $row.MangaUpdatesID
  if ($id -notmatch '^[1-9][0-9]*$') { throw 'Invalid MangaUpdates series ID' }
  if (!$catalog.Contains($id)) {
    $catalog[$id] = [pscustomobject]@{
      id = $id; title = $row.Titulo; cover = $null; latest = $null; updated = $null; fetched = 0
    }
  }
}
function Save-Catalog {
  $json = ConvertTo-Json -InputObject @($catalog.Values) -Depth 4 -Compress
  [IO.File]::WriteAllText($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath), $json)
}
Save-Catalog
foreach ($row in $rows) {
  $id = $row.MangaUpdatesID
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  if ($now - $catalog[$id].fetched -lt 86400000) { continue }
  try {
    $data = Invoke-RestMethod "https://api.mangaupdates.com/v1/series/$id" -TimeoutSec 12 -ErrorAction Stop
    if ([string]$data.series_id -ne $id -or !$data.title) { throw 'Unexpected series data' }
    $catalog[$id] = [pscustomobject]@{
      id = $id; title = $data.title; cover = $data.image.url.original
      latest = $data.latest_chapter; updated = $data.last_updated.as_rfc3339; fetched = $now
    }
    Save-Catalog
  } catch {
    Write-Warning "Series ${id}: $($_.Exception.Message)"
    if ($_.Exception.Message -match '403|429') { break }
  }
  Start-Sleep -Milliseconds 850
}
Write-Output ("Catalog entries: {0}, fetched: {1}" -f $catalog.Count, @($catalog.Values | Where-Object fetched).Count)
