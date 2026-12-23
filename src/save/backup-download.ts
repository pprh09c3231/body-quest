export function downloadBackup(text: string, filename = 'bodyquest-backup.json') {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function exportStamp() {
  try {
    const key = 'bodyquest-backup-reminder';
    const stored = localStorage.getItem(key);
    if (stored && Number.isFinite(Number(stored))) return Number(stored);
    const now = Date.now();
    localStorage.setItem(key, String(now));
    return now;
  } catch { return Date.now(); }
}

export function markBackupExport() {
  try { localStorage.setItem('bodyquest-backup-reminder', String(Date.now())); } catch { /* Storage can be unavailable. */ }
}
