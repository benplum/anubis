try {
  localStorage.setItem('demo_preferences', '1');
} catch (_error) {
  // storage blocked
}
window.demoScriptRan('preferences');
