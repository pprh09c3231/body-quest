if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch((error) => {
    console.error('Service Worker の登録に失敗しました。', error);
  });
}
