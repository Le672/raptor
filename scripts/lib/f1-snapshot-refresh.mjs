function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]));
}
function contents(value) {
  if (!value) return "";
  const { fetchedAt, ...payload } = value;
  return JSON.stringify(ordered(payload));
}
export function chooseSnapshot(action, previous, candidate) {
  if (!candidate || !Number.isFinite(Date.parse(candidate.fetchedAt)) || candidate.stale ||
      candidate.unavailable || (candidate.errors && (!Array.isArray(candidate.errors) || candidate.errors.length))) return previous;
  if (previous && Date.parse(candidate.fetchedAt) < Date.parse(previous.fetchedAt)) return previous;
  if (action === "season" && (!candidate.races?.length ||
      (previous?.races?.length ?? 0) > candidate.races.length ||
      (previous?.drivers?.length && !candidate.drivers?.length) ||
      (previous?.teams?.length && !candidate.teams?.length))) return previous;
  if (action === "results" && (!candidate.race?.date || !candidate.results?.length ||
      (previous?.race?.date && previous.race.date > candidate.race.date) ||
      (previous?.race?.date === candidate.race.date && previous.results?.length > candidate.results.length))) return previous;
  if (action === "leclerc" && (!Array.isArray(candidate.fourths) || candidate.fourths.length < (previous?.fourths?.length ?? 0))) return previous;
  return contents(previous) === contents(candidate) ? previous : candidate;
}
