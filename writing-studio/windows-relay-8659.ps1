$ErrorActionPreference = 'Stop'
if ($env:WRITING_STUDIO_ENABLE_LEGACY_RELAY -ne '1') {
    throw 'windows-relay-8659.ps1 is a leftover debug proxy and is disabled. Run writing-studio.cmd start instead.'
}
$listenAddress = [System.Net.IPAddress]::Parse('127.0.0.1')
$listenPort = if ($env:WRITING_STUDIO_RELAY_LISTEN_PORT) { [int]$env:WRITING_STUDIO_RELAY_LISTEN_PORT } else { 8659 }
$targetHost = $env:WRITING_STUDIO_RELAY_TARGET_HOST
$targetPort = if ($env:WRITING_STUDIO_RELAY_TARGET_PORT) { [int]$env:WRITING_STUDIO_RELAY_TARGET_PORT } else { 8659 }
if ([string]::IsNullOrWhiteSpace($targetHost)) {
    throw 'Set WRITING_STUDIO_RELAY_TARGET_HOST before enabling the leftover relay.'
}
$listener = [System.Net.Sockets.TcpListener]::new($listenAddress, $listenPort)
$listener.Start()
while ($true) {
  $client = $listener.AcceptTcpClient()
  try {
    $target = [System.Net.Sockets.TcpClient]::new($targetHost, $targetPort)
    $clientStream = $client.GetStream()
    $targetStream = $target.GetStream()
    $a = $clientStream.CopyToAsync($targetStream)
    $b = $targetStream.CopyToAsync($clientStream)
    [System.Threading.Tasks.Task]::WaitAny(@($a, $b)) | Out-Null
  } catch {
  } finally {
    try { $client.Close() } catch {}
    try { $target.Close() } catch {}
  }
}
