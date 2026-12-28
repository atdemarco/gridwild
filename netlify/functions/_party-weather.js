const fields = {
  code: [0, 99],
  tempC: [-120, 80],
  cloud: [0, 100],
  precipMm: [0, 2000],
  snowCm: [0, 2000],
  windKmh: [0, 600],
  windDeg: [0, 360],
  visibilityM: [0, 1000000]
};
function conditions(sample, now) {
  const time = sample?.time;
  if (!Number.isFinite(time) || time > now + 60000 || now - time > 40 * 60000) return null;
  const result = { time };
  for (const [key, [min, max]] of Object.entries(fields)) {
    const value = sample[key];
    if (!Number.isFinite(value) || value < min || value > max) return null;
    result[key] = value;
  }
  return result;
}
async function readWeather(db, id) {
  const { data, error } = await db
    .from("party_weather")
    .select("player_id,recorded_at,conditions")
    .eq("party_id", id)
    .order("recorded_at");
  if (error) console.warn("Party weather unavailable", error.code);
  return data || [];
}
module.exports = { conditions, readWeather };
