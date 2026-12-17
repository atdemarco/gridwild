/* global module */
// Shared by the browser and Netlify functions. Turn off individual modules here.
(function () {
  const features = Object.freeze({ invites: true, friends: true, inatSocial: true });
  if (typeof module !== "undefined" && module.exports) module.exports = features;
  else window.GridWildSocialFeatures = features;
})();
