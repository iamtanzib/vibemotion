const { execFile } = require('child_process');
const { promisify } = require('util');
const { fail } = require('./library');

const runFile = promisify(execFile);
const MAC_SCRIPT = 'set chosenFolder to choose folder with prompt "Choose a folder containing your motion projects"\nreturn POSIX path of chosenFolder';
const WINDOWS_SCRIPT = 'Add-Type -AssemblyName System.Windows.Forms; $dialog = New-Object System.Windows.Forms.FolderBrowserDialog; $dialog.Description = "Choose a folder containing your motion projects"; $dialog.ShowNewFolderButton = $false; if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; [Console]::Write($dialog.SelectedPath) }; $dialog.Dispose()';

function createFolderPicker({ platform = process.platform, run = runFile } = {}) {
  let active = false;
  return async function chooseFolder(prompt = 'Choose a folder containing your motion projects') {
    if (active) throw fail('A folder chooser is already open. Finish or cancel it first.', 409);
    active = true;
    try {
      let result;
      if (platform === 'darwin') result = await run('osascript', ['-e', MAC_SCRIPT.replace('Choose a folder containing your motion projects', prompt)]);
      else if (platform === 'win32') result = await run('powershell.exe', ['-NoProfile', '-STA', '-EncodedCommand', Buffer.from(WINDOWS_SCRIPT.replace('Choose a folder containing your motion projects', prompt).replace('ShowNewFolderButton = $false', 'ShowNewFolderButton = $true'), 'utf16le').toString('base64')], { windowsHide: true });
      else {
        try { result = await run('zenity', ['--file-selection', '--directory', '--title=Choose a folder containing your motion projects']); }
        catch (e) { if (e.code !== 'ENOENT') throw e; result = await run('kdialog', ['--getexistingdirectory', '.', '--title', 'Choose a folder containing your motion projects']); }
      }
      return result.stdout.trim() || null;
    } catch (e) {
      if (platform === 'darwin' ? /\(-128\)/.test(e.stderr || e.message) : e.code === 1) return null;
      throw fail('The folder chooser could not open. Use “Enter a folder location” below instead.', 503);
    } finally { active = false; }
  };
}

module.exports = { createFolderPicker, MAC_SCRIPT };
