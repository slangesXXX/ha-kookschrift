(() => {
  const api = async (p, o = {}) => {
    let r;
    try {
      r = await fetch("api/" + p, o);
    } catch {
      throw Object.assign(new Error("Geen verbinding met Home Assistant."), { code: "unavailable", weg: true });
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.fout || "De server reageert niet."), { code: r.status === 413 ? "quota_exceeded" : r.status === 429 ? "rate_limited" : r.status < 500 && r.status !== 401 ? "invalid_argument" : "unavailable", weg: [401, 502, 503, 504].includes(r.status) && !j.fout });
    return j;
  };
  const post = (p, d) => api(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(d) });
  window.KS = { blob: "foto/", pdf: "pdf/", status: null };
  let data = null, rev = 0, open = 0, seq = 0, mis = 0, bezig = false;
  const L = [], wacht = /* @__PURE__ */ new Map();
  const snap = (c) => ({ docs: Object.entries(data[c] || {}).map(([id, d]) => ({ id, exists: true, data: () => d })), metadata: { fromCache: false } });
  const meld = (c) => L.filter((x) => x[0] === c).forEach((x) => x[1](snap(c)));
  const stand = () => {
    var _a;
    return (_a = KS.status) == null ? void 0 : _a.call(KS, mis > 1 ? "Geen verbinding met Home Assistant. Wijzigingen worden bewaard zodra de verbinding terug is. Sluit de app niet." : "");
  };
  const pad = (c, id) => {
    if (!/^[a-z]+$/.test(c) || !/^[\w.~:@+-]{1,200}$/.test(id) || /^\.+$/.test(id)) throw Object.assign(new Error("Ongeldige naam"), { code: "invalid_argument" });
    return "db/" + c + "/" + encodeURIComponent(id);
  };
  const zend = (c, id, d) => api(pad(c, id), d ? { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(d) } : { method: "DELETE" });
  const zet = (c, id, d) => {
    if (d) data[c][id] = d;
    else delete data[c][id];
  };
  async function stuurAchterstand() {
    var _a;
    for (const [k, [c, id, d]] of [...wacht]) {
      await zend(c, id, d);
      if (((_a = wacht.get(k)) == null ? void 0 : _a[2]) === d) wacht.delete(k);
    }
  }
  async function haal() {
    if (bezig) return;
    bezig = true;
    const voor = seq;
    try {
      if (wacht.size && !open) await stuurAchterstand();
      const j = await api("db?rev=" + rev);
      if (mis) {
        mis = 0;
        stand();
      }
      if (!j.db || open || wacht.size || voor !== seq) return;
      const oud = data;
      data = j.db;
      rev = j.rev;
      for (const c of Object.keys(data)) if (!oud || JSON.stringify(oud[c]) !== JSON.stringify(data[c])) meld(c);
    } catch (e) {
      if (!e.weg && window.KSLOG) KSLOG("laden: " + (e && (e.stack || e.message) || e));
      if (e.weg || !data) {
        mis++;
        stand();
      } else for (const k of wacht.keys()) wacht.delete(k);
    } finally {
      bezig = false;
    }
  }
  setInterval(() => {
    if (document.visibilityState === "visible") haal();
  }, 4e3);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") haal();
  });
  addEventListener("online", haal);
  addEventListener("beforeunload", (e) => {
    if (wacht.size) e.preventDefault();
  });
  const doe = async (c, id, d) => {
    pad(c, id);
    open++;
    seq++;
    const k = c + "/" + id;
    wacht.delete(k);
    try {
      await zend(c, id, d);
      if (data) {
        zet(c, id, d);
        meld(c);
      }
    } catch (e) {
      if (e.weg) {
        wacht.set(k, [c, id, d]);
        if (data) zet(c, id, d);
        mis = Math.max(mis, 2);
        stand();
        return;
      }
      rev = 0;
      throw e;
    } finally {
      open--;
      seq++;
    }
  };
  const db = { collection: (c) => ({ onSnapshot(f) {
    L.push([c, f]);
    if (data) f(snap(c));
    return () => {
    };
  } }), doc: (p) => {
    const i = p.indexOf("/"), c = p.slice(0, i), id = p.slice(i + 1);
    return { set: (d) => doe(c, id, d), delete: () => doe(c, id, null) };
  } };
  const b64 = (b) => new Promise((ok, nee) => {
    const l = new FileReader();
    l.onload = () => ok(l.result.split(",")[1]);
    l.onerror = nee;
    l.readAsDataURL(b);
  });
  async function vraag(prompt, o = {}, quick) {
    var _a, _b;
    const images = [];
    for (const b of o.images || []) images.push(await b64(b));
    let t, mislukt = 0;
    try {
      t = await post("claude", { prompt, images, quick });
    } catch (e) {
      throw { code: e.code === "rate_limited" ? "rate_limited" : "upstream_error" };
    }
    for (; ; ) {
      await new Promise((ok) => setTimeout(ok, 900));
      if ((_a = o.signal) == null ? void 0 : _a.aborted) {
        api("claude/" + t.id, { method: "DELETE" }).catch(() => {
        });
        throw { code: "cancelled" };
      }
      let j;
      try {
        j = await api("claude/" + t.id);
        mislukt = 0;
      } catch (e) {
        if (e.weg && ++mislukt < 20) continue;
        throw { code: "upstream_error" };
      }
      if (!j.klaar) continue;
      if (j.fout) throw { code: j.fout };
      (_b = o.onText) == null ? void 0 : _b.call(o, { text: j.text, delta: j.text });
      return j;
    }
  }
  const sample = async (p, o) => {
    const j = await vraag(p, o, true);
    return { text: j.text, truncated: !!j.kort };
  };
  sample.json = async (p, o) => {
    const j = await vraag(p + "\n\nAntwoord met alleen geldige JSON.", o, false), a = j.text.indexOf("{"), z = j.text.lastIndexOf("}");
    try {
      return JSON.parse(j.text.slice(a, z + 1));
    } catch {
      throw { code: "invalid_json", text: j.text };
    }
  };
  sample.limits = async () => ({ images: { maxCount: 8 } });
  let st;
  const status = () => st != null ? st : st = api("status").catch((e) => {
    st = void 0;
    throw e;
  });
  const metStatus = async () => {
    for (; ; ) try {
      return await status();
    } catch {
      await new Promise((ok) => setTimeout(ok, 3e3));
    }
  };
  const eerst = haal();
  async function bewaarBestand({ filename, data: data2 }) {
    const b = new Blob([data2], { type: "application/json" });
    if (matchMedia("(pointer:coarse)").matches && navigator.canShare) try {
      const f = new File([b], filename, { type: "application/json" });
      if (navigator.canShare({ files: [f] })) {
        await navigator.share({ files: [f] });
        return;
      }
    } catch (e) {
      if ((e == null ? void 0 : e.name) === "AbortError") throw e;
    }
    const u = URL.createObjectURL(b), a = document.createElement("a");
    a.href = u;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 3e4);
  }
  const C = {
    db: async () => {
      while (!data) {
        await new Promise((ok) => setTimeout(ok, 800));
        if (!data) await haal();
      }
      return db;
    },
    assets: async () => ({ upload: (b) => api("foto", { method: "POST", body: b }) }),
    sample: async () => (await metStatus()).claude ? sample : null,
    web: async () => (await metStatus()).claude ? { lees: async (url) => (await post("pagina", { url })).tekst } : null,
    ha: async () => (await metStatus()).ha ? { lijst: (items) => post("lijst", { items }) } : null,
    downloads: async () => ({ save: bewaarBestand }),
    deel: async () => ({ stand: () => api("deel"), maak: (d) => post("deel", d), stop: (id) => api("deel/" + id, { method: "DELETE" }) })
  };
  window.claude = { use: async (n) => {
    await eerst;
    return C[n] ? C[n]() : null;
  } };
})();
