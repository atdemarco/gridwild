// Labels for the simulator only. The normal 3D loader supplies the camera math.
(function () {
  const profiles = { classic: "Original", walk: "Walk", scout: "Scout" };
  if (typeof module !== "undefined" && module.exports) module.exports = { profiles };
  else window.GridWildCameraStudy = { profiles };
})();
