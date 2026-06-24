# Minimal dependency-free static file server (raw TCP, no admin/URLACL needed).
# Used only for local preview/verification of the kanban app.
param([int]$Port = 8000)

$root = Split-Path -Parent $PSScriptRoot  # project root (parent of .claude)
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
$listener.Start()
Write-Host "Serving $root on http://localhost:$Port/"

$mime = @{
  '.html' = 'text/html'; '.css' = 'text/css'; '.js' = 'text/javascript';
  '.json' = 'application/json'; '.png' = 'image/png'; '.ico' = 'image/x-icon'
}

while ($true) {
  $client = $listener.AcceptTcpClient()
  try {
    $stream = $client.GetStream()
    # Don't let a speculative/idle browser connection (one that opens but sends
    # no request) block the single-threaded loop forever.
    $stream.ReadTimeout = 4000
    $reader = [System.IO.StreamReader]::new($stream)
    $requestLine = $reader.ReadLine()
    if (-not $requestLine) { $client.Close(); continue }

    $path = ($requestLine -split ' ')[1]
    if ($path -eq '/' ) { $path = '/index.html' }
    $path = ($path -split '\?')[0]
    $file = Join-Path $root ($path.TrimStart('/') -replace '/', '\')

    if (Test-Path $file -PathType Leaf) {
      $bytes = [System.IO.File]::ReadAllBytes($file)
      $ext = [System.IO.Path]::GetExtension($file).ToLower()
      $ct = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
      $header = "HTTP/1.1 200 OK`r`nContent-Type: $ct`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`n`r`n"
    } else {
      $bytes = [System.Text.Encoding]::UTF8.GetBytes('Not Found')
      $header = "HTTP/1.1 404 Not Found`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`n`r`n"
    }

    $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($header)
    $stream.Write($headerBytes, 0, $headerBytes.Length)
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Flush()
  } catch { }
  finally { $client.Close() }
}
