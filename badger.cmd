@echo off
rem Plotbadger launcher. Uses the bundled Node 22 runtime if present, else the system Node (needs 22.18+).
setlocal
set "BADGER_ROOT=%~dp0"
if exist "%BADGER_ROOT%.runtime\node.exe" (set "BADGER_NODE=%BADGER_ROOT%.runtime\node.exe") else (set "BADGER_NODE=node")
"%BADGER_NODE%" --disable-warning=ExperimentalWarning "%BADGER_ROOT%cli\badger.ts" %*
