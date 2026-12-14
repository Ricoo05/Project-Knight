# Link the checkout to the current user's Windows desktop.
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$python=py -3.13 -I -c "import sys, pathlib; assert sys.maxsize > 2**32; print(pathlib.Path(sys.executable).with_name('pythonw.exe'))"
if(!$python -or !(Test-Path -LiteralPath $python)){throw 'Install Python 3.13 for x64 Windows first.'}
$path=Join-Path ([Environment]::GetFolderPath('Desktop')) 'Project Knight.lnk'
$shell=New-Object -ComObject WScript.Shell
$link=$shell.CreateShortcut($path)
$arguments='-I -B "'+(Join-Path $root 'knight.pyw')+'"'
if((Test-Path -LiteralPath $path) -and $link.Arguments -ne $arguments){throw 'A shortcut named Project Knight already points elsewhere.'}
$link.TargetPath=$python
$link.Arguments=$arguments
$link.WorkingDirectory=$root
$link.IconLocation=(Join-Path $root 'knight.ico')+',0'
$link.Description='Project Knight   /   Motion studio, desktop control and element lab'
$link.Save()
Write-Output $path
