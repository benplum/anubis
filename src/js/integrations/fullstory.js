let startupDisabled = false;

function getFullStory() {
  const fs = window[window._fs_namespace || 'FS'];
  return typeof fs === 'function' ? fs : null;
}

// FullStory's snippet refuses to install if its global already exists, so Anubis never
// creates or traps it. Instead `_fs_capture_on_startup`, which FullStory reads when it
// loads, follows the choice while consent is denied; FS('start') and FS('shutdown')
// change a FullStory that is already on the page. A granted visitor with no denial on
// this page is left untouched, so FullStory starts as configured.
function applyFullStory(consent) {
  const fs = getFullStory();
  if (consent.analytics_storage === 'granted') {
    if (startupDisabled) {
      window._fs_capture_on_startup = true;
      if (fs) {
        fs('start');
      }
    }
    return;
  }
  startupDisabled = true;
  window._fs_capture_on_startup = false;
  if (fs) {
    fs('shutdown');
  }
}

export default {
  id: 'fullstory',
  apply(command, consent) {
    applyFullStory(consent);
  },
};
