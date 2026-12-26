// RoarList for Claude: the person's shot lists, storyboard pictures, floor plans and script (roarlist_projects, as them).
// Brought here on 26 Dec 2026 from the Worker that was live (1.5.0): 1.2.0 to 1.5.0 had been put up by hand, not from
// this folder, so a deploy from here would have taken these tools away.
const RL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rlStr = (x, n = 2e3) => typeof x === "string" ? x.slice(0, n) : x == null ? "" : String(x).slice(0, n)
const rlFold = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/ς/g, "σ").trim()
const rlShot = (s, keep) => ({
  id: keep?.id || crypto.randomUUID(),
  size: rlStr(s?.size ?? keep?.size, 40), angle: rlStr(s?.angle ?? keep?.angle, 40), move: rlStr(s?.move ?? keep?.move, 60), lens: rlStr(s?.lens ?? keep?.lens, 60),
  description: rlStr(s?.description ?? keep?.description), cast: rlStr(s?.cast ?? keep?.cast, 300),
  duration: Math.max(0, Number(s?.duration ?? keep?.duration) || 0), notes: rlStr(s?.notes ?? keep?.notes),
  image: keep?.image || "", done: s?.done != null ? !!s.done : !!keep?.done
})
const rlScene = (sc, i) => ({ id: crypto.randomUUID(), number: rlStr(sc?.number, 20) || String(i + 1), heading: rlStr(sc?.heading, 200), shots: (Array.isArray(sc?.shots) ? sc.shots : []).slice(0, 300).map((s) => rlShot(s)) })
const rlCount = (d) => { let shots = 0, done = 0; for (const sc of d.scenes || []) for (const s of sc.shots || []) { shots++; if (s.done) done++; } return { shots, done }; }
async function rlFind(sb, which) {
  const rows = await sb.select("roarlist_projects", "select=id,data,updated_at&order=updated_at.desc") || [];
  if (!which) throw new Error("Say which shot list (its title or id). roarlist_list shows them.");
  if (RL_UUID.test(which)) { const r = rows.find((x) => x.id === which); if (r) return r; }
  const w = rlFold(which);
  const hit = rows.filter((r) => rlFold(r.data?.title) === w);
  const near = hit.length ? hit : rows.filter((r) => rlFold(r.data?.title).includes(w));
  if (near.length === 1) return near[0];
  if (!near.length) throw new Error(`No shot list called "${which}". roarlist_list shows them.`);
  throw new Error(`More than one shot list matches "${which}": ${near.map((r) => `${r.data?.title} (${r.id})`).join(", ")}. Give the id.`);
}
const RL_META = ["title", "client", "director", "dop", "date", "aspect", "notes"];
const RL_SHOT_PROPS = {
  size: { type: "string", description: "ECU, CU, MCU, MS, MWS, WS, EWS, INS, OTS, POV, 2S or free text" },
  angle: { type: "string", description: "eye, high, low, dutch, overhead, ground" },
  move: { type: "string", description: "static, pan, tilt, dolly, track, handheld, steadicam, gimbal, crane, drone, zoom or free text" },
  lens: { type: "string" }, description: { type: "string" }, cast: { type: "string" },
  duration: { type: "number", description: "seconds" }, notes: { type: "string" }, done: { type: "boolean" }
};
const RL_SCENES = { type: "array", items: { type: "object", properties: { number: { type: "string" }, heading: { type: "string", description: "INT. WAREHOUSE - DAY" }, shots: { type: "array", items: { type: "object", properties: RL_SHOT_PROPS } } } } };
// roar-connect 1.4.0: roarlist_plan (floor plan & lights per scene). Inserted into the bundle before `var ROARLIST_TOOLS`.
const RL_KINDS = ["camera", "light", "actor", "prop", "note"];
const RL_IMG = /^[a-z0-9-]{8,40}\.(png|jpe?g|webp|gif)$/;
const rlNum = (x, d = 0) => typeof x === "number" && isFinite(x) ? x : typeof x === "string" && x.trim() && isFinite(Number(x)) ? Number(x) : d
const rlClamp = (v, a, b) => Math.min(b, Math.max(a, v))
const rlItem = (it, i, keep) => {
  const g = (k) => it?.[k] !== void 0 ? it[k] : keep?.[k];
  const kind = RL_KINDS.includes(g("kind")) ? g("kind") : "note";
  const shots = g("shots");
  return {
    id: rlStr(g("id"), 60) || `m${i + 1}`, kind,
    x: rlClamp(rlNum(g("x"), 0.5), 0, 1), y: rlClamp(rlNum(g("y"), 0.5), 0, 1), rot: (rlNum(g("rot")) % 360 + 360) % 360,
    label: rlStr(g("label"), 60),
    shots: (Array.isArray(shots) ? shots : typeof shots === "string" ? shots.split(/[\s,]+/) : []).map((x) => rlStr(x, 12).trim()).filter(Boolean).slice(0, 60),
    lens: rlStr(g("lens"), 60), height: rlStr(g("height"), 40), fixture: rlStr(g("fixture"), 120),
    kelvin: rlClamp(Math.round(rlNum(g("kelvin"))), 0, 2e4), power: rlStr(g("power"), 80), role: rlStr(g("role"), 30),
    beam: rlClamp(rlNum(g("beam")), 0, 180), notes: rlStr(g("notes"), 1e3)
  };
}
async function rlImage(url, b64) {
  const MAX = 15728640;
  const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
  let bytes, type;
  if (url) {
    let u;
    try { u = new URL(url); } catch { throw new Error(`Not an address: ${url}`); }
    if (u.protocol !== "https:") throw new Error("Picture addresses must be https.");
    const res = await fetch(u.toString(), { redirect: "follow" });
    if (!res.ok) throw new Error(`The picture could not be fetched (${res.status}): ${url}`);
    type = String(res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    bytes = new Uint8Array(await res.arrayBuffer());
  } else {
    const s = String(b64).replace(/^data:([^;]+);base64,/, (m, ty) => { type = ty; return ""; }).replace(/\s/g, "");
    bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  }
  if (!bytes.length || bytes.length > MAX) throw new Error("A picture is empty or bigger than 15 MB.");
  const sig = bytes[0] === 137 && bytes[1] === 80 ? "image/png" : bytes[0] === 255 && bytes[1] === 216 ? "image/jpeg" : bytes[0] === 71 && bytes[1] === 73 ? "image/gif" : bytes[8] === 87 && bytes[9] === 69 ? "image/webp" : "";
  type = sig || type;
  if (!EXT[type]) throw new Error("Pictures must be png, jpeg, webp or gif.");
  // the picture's width / height, read from its header (png, jpeg), for the plan's proportions
  let ratio = 0;
  try {
    if (type === "image/png") { const dv = new DataView(bytes.buffer, bytes.byteOffset); ratio = dv.getUint32(16) / dv.getUint32(20); }
    else if (type === "image/jpeg") {
      for (let i = 2; i < bytes.length - 9; ) {
        if (bytes[i] !== 255) { i++; continue; }
        const m = bytes[i + 1], len = bytes[i + 2] << 8 | bytes[i + 3];
        if (m >= 192 && m <= 207 && m !== 196 && m !== 200 && m !== 204) { const h = bytes[i + 5] << 8 | bytes[i + 6], w = bytes[i + 7] << 8 | bytes[i + 8]; ratio = w / h; break; }
        i += 2 + len;
      }
    }
  } catch { ratio = 0; }
  return { bytes, type, ext: EXT[type], ratio: ratio > 0.2 && ratio < 5 ? Math.round(ratio * 1e3) / 1e3 : 0 };
}
const RL_ITEM_PROPS = {
  id: { type: "string", description: "Keep it to change the same mark later (merge)." },
  kind: { type: "string", enum: RL_KINDS },
  x: { type: "number", description: "0..1 across the plan picture, 0 = left" },
  y: { type: "number", description: "0..1 down the plan picture, 0 = top" },
  rot: { type: "number", description: "Where it points, degrees clockwise, 0 = towards the top of the picture" },
  label: { type: "string", description: "A, B (cameras) / K1, L2 (lights) / a name" },
  shots: { type: "array", items: { type: "string" }, description: "camera: the shots taken from here, as RoarList numbers them (1A, 1B; no I or O)" },
  lens: { type: "string", description: "camera: 35mm" }, height: { type: "string", description: "camera: 160cm" },
  fixture: { type: "string", description: "light: Aputure 600d + softbox 90" }, kelvin: { type: "number", description: "light: 3200, 5600…" },
  power: { type: "string", description: "light: level and gels, 50%, 1/4 CTO" },
  role: { type: "string", description: "light: key, fill, back, practical, ambience, bounce, negative" },
  beam: { type: "number", description: "how wide the beam or the view is, degrees (0 = from the lens, or 40 for a light)" },
  notes: { type: "string" }
};

export const ROARLIST_TOOLS = [
  {
    name: "roarlist_list",
    title: "RoarList: list shot lists",
    description: "The person's shot lists in RoarList (themadlions.com/roarlist): title, id, shoot day, shots and how many are done.",
    inputSchema: { type: "object", properties: {} },
    annotations: { title: "List RoarList shot lists", readOnlyHint: true, openWorldHint: false },
    async run(sb) {
      const rows = await sb.select("roarlist_projects", "select=id,data,updated_at&order=updated_at.desc") || [];
      return { shot_lists: rows.map((r) => ({ id: r.id, title: r.data?.title || "", date: r.data?.date || void 0, client: r.data?.client || void 0, ...rlCount(r.data || {}), updated: r.updated_at })) };
    }
  },
  {
    name: "roarlist_read",
    title: "RoarList: read a shot list",
    description: "One RoarList shot list whole: its details and every scene and shot (size, angle, move, lens, description, cast, duration, notes, done), each scene's floor plan with its cameras and lights when it has one, and its script paragraph by paragraph with the shots that cover each and its tick.",
    inputSchema: { type: "object", required: ["shot_list"], properties: { shot_list: { type: "string", description: "Its title or id." } } },
    annotations: { title: "Read a RoarList shot list", readOnlyHint: true, openWorldHint: false },
    async run(sb, a) {
      const r = await rlFind(sb, a.shot_list);
      const d = r.data || {};
      return { id: r.id, ...Object.fromEntries(RL_META.map((k) => [k, d[k] || void 0])), ...rlCount(d), scenes: (d.scenes || []).map((sc) => ({ number: sc.number, heading: sc.heading, shots: (sc.shots || []).map((s, i) => ({ n: i + 1, size: s.size, angle: s.angle, move: s.move, lens: s.lens, description: s.description, cast: s.cast, duration: s.duration || void 0, notes: s.notes, frame: s.image ? true : void 0, done: s.done })), plan: sc.plan ? { block: sc.plan.block || void 0, picture: !!sc.plan.image, ratio: sc.plan.ratio, photos: (sc.plan.photos || []).length, notes: sc.plan.notes || void 0, items: sc.plan.items } : void 0, script: Array.isArray(sc.script) && sc.script.length ? sc.script.map((p, i) => ({ n: i + 1, text: p.text, shots: p.shots, done: p.done || void 0 })) : void 0 })) };
    }
  },
  {
    name: "roarlist_write",
    title: "RoarList: make or fill a shot list",
    description: "Makes a new RoarList shot list with its scenes and shots, or adds scenes to one that exists (mode append), or changes its details. It opens in RoarList on the web and on the computer with the same account. mode replace rewrites all the scenes of an existing one: shots that keep their place keep their frames.",
    inputSchema: {
      type: "object",
      properties: {
        shot_list: { type: "string", description: "An existing shot list (title or id). Leave out to make a new one." },
        mode: { type: "string", enum: ["create", "append", "replace"], description: "Default create when shot_list is left out, append when it is given." },
        title: { type: "string" }, client: { type: "string" }, director: { type: "string" }, dop: { type: "string" },
        date: { type: "string", description: "Shoot day, YYYY-MM-DD" },
        aspect: { type: "string", description: "Storyboard frames: 16:9, 2.39:1, 1.85:1, 4:3, 1:1, 9:16" },
        notes: { type: "string" },
        scenes: RL_SCENES
      }
    },
    annotations: { title: "Write a RoarList shot list", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async run(sb, a) {
      if (a.date && !/^\d{4}-\d{2}-\d{2}$/.test(a.date)) throw new Error("The date is YYYY-MM-DD.");
      const scenes = (Array.isArray(a.scenes) ? a.scenes : []).slice(0, 200).map(rlScene);
      const meta = Object.fromEntries(RL_META.filter((k) => typeof a[k] === "string").map((k) => [k, rlStr(a[k], k === "notes" ? 4e3 : 200)]));
      const now = Date.now();
      if (!a.shot_list) {
        if (!meta.title) throw new Error("Give the new shot list a title.");
        const id = crypto.randomUUID();
        const data = { id, title: "", client: "", director: "", dop: "", date: "", aspect: "16:9", notes: "", ...meta, scenes, createdAt: now, updatedAt: now };
        await sb.insert("roarlist_projects", { id, data });
        return { made: { id, title: data.title, scenes: scenes.length, ...rlCount(data) }, open: "https://themadlions.com/roarlist/" };
      }
      const r = await rlFind(sb, a.shot_list);
      const d = r.data || {};
      const mode = a.mode || "append";
      let next = Array.isArray(d.scenes) ? d.scenes : [];
      if (mode === "replace") {
        next = scenes.map((sc, i) => { const old = next[i]; return old ? { ...sc, id: old.id, ...old.plan ? { plan: old.plan } : {}, ...old.script ? { script: old.script } : {}, shots: sc.shots.map((s, j) => old.shots?.[j] ? { ...s, id: old.shots[j].id, image: old.shots[j].image || "" } : s) } : sc; });
      } else if (mode === "append") next = [...next, ...scenes];
      else throw new Error("That shot list exists already: use mode append or replace.");
      const data = { ...d, ...meta, id: r.id, scenes: next, updatedAt: now };
      const out = await sb.patch("roarlist_projects", `id=eq.${r.id}`, { data });
      if (!out?.length) throw new Error("RoarList did not take the change.");
      return { saved: { id: r.id, title: data.title, mode, scenes: next.length, ...rlCount(data) } };
    }
  },
  {
    name: "roarlist_frame",
    title: "RoarList: put a frame on a shot",
    description: "Puts a storyboard frame (picture) on one shot of a RoarList shot list, found by its scene number and its place in the scene (1 for the first). Give the picture as an https image_url that RoarList fetches, or as image_base64 (png, jpeg, webp or gif, 15 MB at most). It replaces the shot's frame, if it had one.",
    inputSchema: { type: "object", required: ["shot_list", "scene", "shot"], properties: { shot_list: { type: "string" }, scene: { type: "string", description: "The scene's number, as RoarList shows it." }, shot: { type: "integer", minimum: 1 }, image_url: { type: "string", description: "https address of the picture" }, image_base64: { type: "string", description: "the picture's bytes in base64, when there is no address" } } },
    annotations: { title: "Put a frame on a RoarList shot", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    async run(sb, a) {
      const r = await rlFind(sb, a.shot_list);
      const d = r.data || {};
      const sc = (d.scenes || []).find((x) => String(x.number) === String(a.scene));
      if (!sc) throw new Error(`No scene ${a.scene}.`);
      const old = sc.shots?.[a.shot - 1];
      if (!old) throw new Error(`Scene ${a.scene} has ${sc.shots?.length || 0} shots.`);
      const MAX = 15728640;
      const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
      let bytes, type;
      if (a.image_url) {
        let u;
        try { u = new URL(a.image_url); } catch { throw new Error("image_url is not an address."); }
        if (u.protocol !== "https:") throw new Error("image_url must be https.");
        const res = await fetch(u.toString(), { redirect: "follow" });
        if (!res.ok) throw new Error(`The picture could not be fetched (${res.status}).`);
        type = String(res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        bytes = new Uint8Array(await res.arrayBuffer());
      } else if (a.image_base64) {
        const b64 = String(a.image_base64).replace(/^data:([^;]+);base64,/, (m, ty) => { type = ty; return ""; }).replace(/\s/g, "");
        bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      } else throw new Error("Give image_url or image_base64.");
      if (!bytes.length || bytes.length > MAX) throw new Error("The picture is empty or bigger than 15 MB.");
      const sig = bytes[0] === 0x89 && bytes[1] === 0x50 ? "image/png" : bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : bytes[0] === 0x47 && bytes[1] === 0x49 ? "image/gif" : bytes[8] === 0x57 && bytes[9] === 0x45 ? "image/webp" : "";
      type = sig || type;
      if (!EXT[type]) throw new Error("The picture must be png, jpeg, webp or gif.");
      if (!sb.me) throw new Error("Not signed in.");
      const name = `frame-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}.${EXT[type]}`;
      await sb.upload("roarlist-images", `${sb.me}/${r.id}/${name}`, bytes, type);
      sc.shots[a.shot - 1] = { ...old, image: name };
      const out = await sb.patch("roarlist_projects", `id=eq.${r.id}`, { data: { ...d, updatedAt: Date.now() } });
      if (!out?.length) throw new Error("RoarList did not take the change.");
      return { saved: { shot_list: d.title, scene: sc.number, shot: a.shot, image: name, bytes: bytes.length } };
    }
  },
  {
    name: "roarlist_script",
    title: "RoarList: the script of a scene, paragraph by paragraph",
    description: "Writes the script of one scene of a RoarList shot list (the Script view): its paragraphs in order, each with the shots that cover it, so the director can tick every paragraph on the day and see what no shot covers. shots are the shot numbers as RoarList shows them (8A, 8B…); a bare letter (A) or a place (2) means that shot of this scene. mode replace (default) puts these paragraphs instead of the old ones and keeps the tick of a paragraph whose text is unchanged; append adds them at the end. remove: true deletes the scene's script.",
    inputSchema: {
      type: "object", required: ["shot_list", "scene"],
      properties: {
        shot_list: { type: "string" }, scene: { type: "string", description: "The scene's number, as RoarList shows it." },
        mode: { type: "string", enum: ["replace", "append"] },
        paragraphs: { type: "array", items: { type: "object", required: ["text"], properties: { text: { type: "string" }, shots: { type: "array", items: { type: "string" }, description: "8A, 8B…" }, done: { type: "boolean" } } } },
        remove: { type: "boolean" }
      }
    },
    annotations: { title: "Write a RoarList scene script", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(sb, a) {
      const r = await rlFind(sb, a.shot_list);
      const d = r.data || {};
      const sc = (d.scenes || []).find((x) => String(x.number) === String(a.scene));
      if (!sc) throw new Error(`No scene ${a.scene}.`);
      const L = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // as RoarList numbers shots: no I, no O
      const no = (i) => `${sc.number || ""}${i < L.length ? L[i] : L[Math.floor(i / L.length) - 1] + L[i % L.length]}`;
      const nos = (sc.shots || []).map((_, i) => no(i));
      const shot = (x) => {
        const s = String(x ?? "").trim().toUpperCase().slice(0, 12);
        if (!s) return "";
        if (/^\d+$/.test(s) && !nos.includes(s)) { const i = Number(s) - 1; return nos[i] || s; }
        if (/^[A-Z]{1,2}$/.test(s)) return `${sc.number || ""}${s}`;
        return s;
      };
      if (a.remove) delete sc.script;
      else {
        const old = Array.isArray(sc.script) ? sc.script : [];
        const given = (Array.isArray(a.paragraphs) ? a.paragraphs : []).slice(0, 200).map((p) => {
          const text = rlStr(p?.text, 6e3).trim();
          const raw = Array.isArray(p?.shots) ? p.shots : typeof p?.shots === "string" ? p.shots.split(/[\s,]+/) : [];
          const shots = [...new Set(raw.map(shot).filter(Boolean))].slice(0, 60);
          const was = old.find((o) => o && o.text === text);
          return { id: was?.id || crypto.randomUUID(), text, shots, done: typeof p?.done === "boolean" ? p.done : !!was?.done };
        }).filter((p) => p.text);
        sc.script = (a.mode === "append" ? [...old, ...given] : given).slice(0, 200);
      }
      const out = await sb.patch("roarlist_projects", `id=eq.${r.id}`, { data: { ...d, updatedAt: Date.now() } });
      if (!out?.length) throw new Error("RoarList did not take the change.");
      const s = sc.script || [];
      const used = new Set(s.flatMap((p) => p.shots));
      return { saved: { shot_list: d.title, scene: sc.number, paragraphs: s.length, ticked: s.filter((p) => p.done).length, uncovered: s.map((p, i) => p.shots.length ? 0 : i + 1).filter(Boolean), shots_with_no_paragraph: nos.filter((n) => !used.has(n)), unknown_shots: [...used].filter((n) => !nos.includes(n)) } };
    }
  },
  {
    name: "roarlist_plan",
    title: "RoarList: floor plan and lights of a scene",
    description: "Writes the floor plan of one scene of a RoarList shot list (the Plan & lights view): a picture underneath (a sketch of the space or a recce photo, given as plan_image_url or plan_image_base64), recce photos (photo_urls), when it is shot (block), lighting notes, and marks placed on the picture: cameras (lens, height, the shots taken from there), lights (fixture, Kelvin, level and gels, role, beam), actors, props and notes. x and y are shares of the picture's width and height (0,0 top left), rot is degrees clockwise from the top. mode replace (default) puts these marks instead of the old ones; merge changes marks with the same id and adds the rest. remove: true deletes the scene's plan.",
    inputSchema: {
      type: "object", required: ["shot_list", "scene"],
      properties: {
        shot_list: { type: "string" }, scene: { type: "string", description: "The scene's number, as RoarList shows it." },
        mode: { type: "string", enum: ["replace", "merge"] },
        block: { type: "string", description: "When it is shot: Day 15:30, Dusk 17:00, Night as day…" },
        notes: { type: "string", description: "The scene's lighting notes" },
        ratio: { type: "number", description: "The plan picture's width / height, when no picture is sent (read from the picture otherwise)" },
        items: { type: "array", items: { type: "object", properties: RL_ITEM_PROPS } },
        plan_image_url: { type: "string", description: "https address of the picture underneath" },
        plan_image_base64: { type: "string", description: "the picture underneath, in base64" },
        photo_urls: { type: "array", items: { type: "string" }, description: "https addresses of recce photos to add to the scene" },
        remove: { type: "boolean" }
      }
    },
    annotations: { title: "Write a RoarList floor plan", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    async run(sb, a) {
      const r = await rlFind(sb, a.shot_list);
      const d = r.data || {};
      const sc = (d.scenes || []).find((x) => String(x.number) === String(a.scene));
      if (!sc) throw new Error(`No scene ${a.scene}.`);
      if (a.remove) {
        delete sc.plan;
      } else {
        const old = sc.plan && typeof sc.plan === "object" ? sc.plan : {};
        const plan = {
          image: RL_IMG.test(old.image || "") ? old.image : "", block: rlStr(old.block, 80), ratio: rlNum(old.ratio, 4 / 3),
          photos: (Array.isArray(old.photos) ? old.photos : []).filter((f) => typeof f === "string" && RL_IMG.test(f)),
          items: (Array.isArray(old.items) ? old.items : []).map((it, i) => rlItem(it, i)), notes: rlStr(old.notes, 4e3)
        };
        if (typeof a.block === "string") plan.block = rlStr(a.block, 80);
        if (typeof a.notes === "string") plan.notes = rlStr(a.notes, 4e3);
        if (a.ratio) plan.ratio = rlClamp(rlNum(a.ratio, 4 / 3), 0.2, 5);
        if (Array.isArray(a.items)) {
          const given = a.items.slice(0, 300);
          if ((a.mode || "replace") === "merge") {
            const byId = new Map(plan.items.map((it) => [it.id, it]));
            for (const [i, it] of given.entries()) { const k = rlStr(it?.id, 60); const was = k && byId.get(k); byId.set(was ? k : k || `m${plan.items.length + i + 1}`, rlItem(it, plan.items.length + i, was)); }
            plan.items = [...byId.values()];
          } else plan.items = given.map((it, i) => rlItem(it, i));
        }
        if (!sb.me) throw new Error("Not signed in.");
        const put = async (img, prefix) => {
          const name = `${prefix}-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}.${img.ext}`;
          await sb.upload("roarlist-images", `${sb.me}/${r.id}/${name}`, img.bytes, img.type);
          return name;
        };
        if (a.plan_image_url || a.plan_image_base64) {
          const img = await rlImage(a.plan_image_url, a.plan_image_base64);
          plan.image = await put(img, "plan");
          if (img.ratio) plan.ratio = img.ratio;
        }
        for (const u of (Array.isArray(a.photo_urls) ? a.photo_urls : []).slice(0, 30)) plan.photos.push(await put(await rlImage(u), "recce"));
        if (plan.image && !plan.photos.includes(plan.image)) plan.photos.unshift(plan.image);
        sc.plan = plan;
      }
      const out = await sb.patch("roarlist_projects", `id=eq.${r.id}`, { data: { ...d, updatedAt: Date.now() } });
      if (!out?.length) throw new Error("RoarList did not take the change.");
      const p = sc.plan;
      return { saved: p ? { shot_list: d.title, scene: sc.number, picture: !!p.image, ratio: p.ratio, photos: p.photos.length, cameras: p.items.filter((x) => x.kind === "camera").length, lights: p.items.filter((x) => x.kind === "light").length, marks: p.items.length } : { shot_list: d.title, scene: sc.number, removed: true } };
    }
  },
  {
    name: "roarlist_shot_update",
    title: "RoarList: change one shot",
    description: "Changes one shot of a RoarList shot list, found by its scene number and its place in the scene (1 for the first): any of size, angle, move, lens, description, cast, duration, notes, or ticks it as shot (done).",
    inputSchema: { type: "object", required: ["shot_list", "scene", "shot"], properties: { shot_list: { type: "string" }, scene: { type: "string", description: "The scene's number, as RoarList shows it." }, shot: { type: "integer", minimum: 1 }, ...RL_SHOT_PROPS } },
    annotations: { title: "Change a RoarList shot", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(sb, a) {
      const r = await rlFind(sb, a.shot_list);
      const d = r.data || {};
      const sc = (d.scenes || []).find((x) => String(x.number) === String(a.scene));
      if (!sc) throw new Error(`No scene ${a.scene}.`);
      const old = sc.shots?.[a.shot - 1];
      if (!old) throw new Error(`Scene ${a.scene} has ${sc.shots?.length || 0} shots.`);
      sc.shots[a.shot - 1] = rlShot(a, old);
      const out = await sb.patch("roarlist_projects", `id=eq.${r.id}`, { data: { ...d, updatedAt: Date.now() } });
      if (!out?.length) throw new Error("RoarList did not take the change.");
      return { saved: { scene: sc.number, shot: a.shot, ...sc.shots[a.shot - 1] } };
    }
  }
];

