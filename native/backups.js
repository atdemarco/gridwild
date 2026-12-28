// Native 7A. IndexedDB owns the draft. Android receives only committed versions,
// and never needs a running WebView to finish a private Wi-Fi transfer.
window.GridWildNativeBackups = function ({
  actor, eligible, assertActor, drafts, storage, makePayload, backupStatus, applyCloud,
  saveSync, hydrate, processDeletions, notify, state, sameTime, schedule
}) {
  const bridge = window.Capacitor?.Plugins?.GridWildBackups;
  if (!bridge || !window.Capacitor.isNativePlatform?.()) return null;
  const api = () => window.GridWildAPI;
  const owner = () => eligible() && storage.owner() === "player:" + api().getPlayerId()
    && api().getSessionToken() ? String(api().getPlayerId()) : "";
  const rows = new Map();
  let tail = Promise.resolve(), selected = null, recovery;
  const busy = id => rows.has(id);
  function status(draft) {
    const info = backupStatus(draft), job = rows.get(draft?.id);
    if (!info.pending || info.conflict || !job || job.version !== draft.updatedAt) return info;
    return { ...info, label: job.status === "needs_attention"
      ? "Private backup needs attention · tap Back up / recover now to retry"
      : "Private backup queued · Wi-Fi only" };
  }
  async function select() {
    const id = owner();
    rows.clear();
    selected = null;
    await bridge.command({ action: "account", owner: id });
    if (id === owner()) selected = id;
  }
  const report = error => {
    state.error = error.message || "Private backup paused. Your device copy is safe.";
    notify();
    return false;
  };
  window.addEventListener("gwAccountChanged", () => select().catch(report));
  bridge.addListener("changed", () => { if (!document.hidden) schedule(100); });

  function channel(who) {
    return (action, params = {}) => {
      assertActor(who);
      if (!owner() || selected !== owner()) throw Error("Backup account changed.");
      return bridge.command({ action, owner: selected, ...params });
    };
  }
  async function stage(local, who, send) {
    const draft = await makePayload(local, who);
    const photos = local.photos.map((photo, index) => {
      const sha256 = draft.photos[index].contentSha256 || "";
      if (photo.serverPreview || !photo.dataUrl) return { id: photo.id, sha256, size: 0 };
      const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,/i.exec(photo.dataUrl);
      if (!match) throw Error("Unsupported photo format. Your device copy is safe.");
      const size = (photo.dataUrl.length - match[0].length) * 3 / 4 -
        (photo.dataUrl.endsWith("==") ? 2 : photo.dataUrl.endsWith("=") ? 1 : 0);
      if (size > 5 * 1024 * 1024) throw Error("A photo exceeds the private backup limit of 5 MB.");
      return { id: photo.id, sha256, size, mime: match[1].toLowerCase().replace("image/jpg","image/jpeg") };
    });
    const id = window.crypto.randomUUID();
    try {
      await send("begin", { id, draft, photos });
      const chunk = 256 * 1024;
      for (const [index, photo] of local.photos.entries()) {
        if (!photos[index].size) continue;
        const raw = photo.dataUrl.slice(photo.dataUrl.indexOf(",") + 1);
        for (let at = 0; at < raw.length; at += chunk)
          await send("chunk", { id, index, offset: at*3/4, bytes: raw.slice(at, at + chunk) });
      }
      const latest = drafts().getDraft(local.id);
      if (!latest || latest.updatedAt !== local.updatedAt || latest.serverMirror?.conflict) {
        await send("forget", { id });
        return;
      }
      await send("commit", { id, session: api().getSessionToken() });
      assertActor(who);
      rows.set(local.id, { id, version: local.updatedAt, status: "queued" });
    } catch (error) {
      if (who === actor()) await send("forget", { id }).catch(() => {});
      throw error;
    }
  }
  async function reconcile(job, who, send, retry) {
    const local = drafts().getDraft(job.draftId);
    if (!local) {
      await send("forget", { id: job.id });
      return;
    }
    const current = job.version === local.updatedAt;
    if (job.status === "completed") {
      const receipt = job.receipt;
      if (receipt?.id !== local.id || receipt.updatedAt !== job.version)
        throw Error("Check this draft before retrying its backup.");
      if (!local.serverMirror?.conflict && (local.serverMirror?.remoteUpdatedAt || "") === job.base) {
        if (current) await applyCloud(receipt, local, who);
        else await saveSync({ ...local, serverMirror: receipt.serverMirror }, who);
        state.lastSuccessAt = new Date().toISOString();
      }
    } else if (job.status === "conflict") {
      await saveSync({ ...local, serverMirror: { ...local.serverMirror, conflict: true } }, who);
    } else if (job.status !== "preparing" && !local.serverMirror?.conflict) {
      // Let commit supersede older work only after the new files are safely staged.
      if (!current || job.status !== "needs_attention" || !retry) {
        rows.set(local.id, job);
        return;
      }
      if (job.receipt && (local.serverMirror?.remoteUpdatedAt || "") === job.base)
        await applyCloud(job.receipt, local, who);
    }
    await send("forget", { id: job.id });
    rows.delete(job.draftId);
  }
  async function run(who, only, retry) {
    if (!owner() || who !== actor()) return false;
    if (selected !== owner()) await select();
    const send = channel(who);
    const { rows: jobs } = await send("list");
    assertActor(who);
    if (!only) rows.clear();
    else rows.delete(only);
    for (const job of jobs) {
      if (only && job.draftId !== only) continue;
      await reconcile(job, who, send, retry);
    }
    const items = only ? [drafts().getDraft(only)] : drafts().loadDrafts();
    for (const item of items) {
      assertActor(who);
      if (!item || item.serverMirror?.conflict || !backupStatus(item).pending ||
          rows.get(item.id)?.version === item.updatedAt) continue;
      try { await stage(item, who, send); }
      catch (error) {
        assertActor(who);
        report(error);
      }
    }
    return !state.error;
  }
  // Serialize disk handoffs only. A slow cloud read must never delay Save draft.
  function queue(only, retry = false) {
    const who = actor();
    if (!owner()) return Promise.resolve(false);
    const next = tail.then(async () => {
      if (who !== actor()) return false;
      state.running = true;
      state.error = "";
      notify();
      try { return await run(who, only, retry); }
      catch (error) { return who === actor() ? report(error) : false; }
      finally { state.running = false; notify(); }
    });
    tail = next.catch(() => {});
    return next;
  }
  async function sync(retry) {
    const who = actor();
    const ok = await queue(null, retry);
    if (!owner() || who !== actor() || window.navigator.onLine === false) return ok;
    if (recovery?.who === who) return recovery.promise;
    const entry = { who };
    entry.promise = (async () => {
      const deleted = await storage.deletions();
      assertActor(who);
      const cloud = await hydrate({ force: retry || deleted.length > 0 });
      if (deleted.length) await processDeletions(cloud, who);
      return ok;
    })().catch(error => who === actor() ? report(error) : false).finally(() => {
      if (recovery === entry) recovery = null;
      notify();
    });
    recovery = entry;
    return entry.promise;
  }
  async function remove(draftId) {
    if (!owner()) return;
    const who = actor();
    try {
      if (selected !== owner()) await select();
      await channel(who)("delete", { draftId });
      rows.delete(draftId);
    } catch (error) { if (who === actor()) report(error); }
  }
  return { queue, remove, sync, status, busy };
};
