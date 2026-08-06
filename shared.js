(function () {
  "use strict";

  const VERSION = 2;
  const STORAGE_KEY = "beksultan-proposals-v2";
  const localIso = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const today = () => localIso(new Date());

  const sample = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    version: VERSION,
    createdAt: new Date().toISOString(),
    clientName: "Нурлан",
    companyName: "NBM Мебель",
    proposalDate: today(),
    budget: 1500000,
    cplMin: 6500,
    cplMax: 9500,
    stages: [{ id: "1", name: "Замер", min: 20, max: 30 }],
    saleConvMin: 40,
    saleConvMax: 60,
    avgCheck: 650000,
    profitMode: "percent",
    profitPerSale: 35,
    price: 300000,
    paymentTerms: "100% перед началом работ",
    whatsapp: "77471949217"
  };

  function number(value) {
    const parsed = Number(String(value ?? "").replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function calculateScenario(input, level) {
    const budget = number(input.budget);
    const cpl = level === "cautious" ? number(input.cplMax) : level === "excellent" ? number(input.cplMin) : (number(input.cplMin) + number(input.cplMax)) / 2;
    const leads = cpl > 0 ? budget / cpl : 0;
    let current = leads;
    const stageResults = (input.stages || []).map(stage => {
      const conversion = level === "cautious" ? number(stage.min) : level === "excellent" ? number(stage.max) : (number(stage.min) + number(stage.max)) / 2;
      current *= conversion / 100;
      return { name: String(stage.name || "Этап"), conversion, count: current, cost: current > 0 ? budget / current : null };
    });
    const saleConversion = level === "cautious" ? number(input.saleConvMin) : level === "excellent" ? number(input.saleConvMax) : (number(input.saleConvMin) + number(input.saleConvMax)) / 2;
    const sales = current * saleConversion / 100;
    const revenue = sales * number(input.avgCheck);
    const unitProfit = input.profitMode === "percent" ? number(input.avgCheck) * number(input.profitPerSale) / 100 : number(input.profitPerSale);
    const profitBeforeAds = sales * unitProfit;
    const profitAfterAds = profitBeforeAds - budget;
    const finalProfit = profitAfterAds - number(input.price);
    const cac = sales > 0 ? budget / sales : null;
    const roas = budget > 0 ? revenue / budget : null;
    const romi = budget > 0 ? profitAfterAds / budget * 100 : null;
    const totalConversion = leads > 0 ? sales / leads * 100 : null;
    const breakEvenSales = unitProfit > 0 ? (budget + number(input.price)) / unitProfit : null;
    return { level, cpl, leads, stageResults, saleConversion, sales, revenue, unitProfit, profitBeforeAds, profitAfterAds, finalProfit, cac, roas, romi, totalConversion, breakEvenSales };
  }

  function calculate(input) {
    return {
      cautious: calculateScenario(input, "cautious"),
      working: calculateScenario(input, "working"),
      excellent: calculateScenario(input, "excellent")
    };
  }

  const formatter = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
  function formatNumber(value) { return formatter.format(number(value)); }
  function formatMoney(value) { return `${formatNumber(value)} ₸`; }
  function formatDate(value) { if (!value) return "—"; return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${value}T12:00:00`)); }

  function toBase64Url(bytes) { let binary = ""; for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, ""); }
  function fromBase64Url(value) { const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4); return Uint8Array.from(atob(padded), char => char.charCodeAt(0)); }
  async function compress(bytes) { if (!("CompressionStream" in window)) return bytes; return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()); }
  async function decompress(bytes) { if (bytes[0] !== 31 || bytes[1] !== 139 || !("DecompressionStream" in window)) return bytes; return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()); }
  async function encodeProposal(data) { const payload = await compress(new TextEncoder().encode(JSON.stringify({ ...data, version: VERSION }))); const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]); const rawKey = new Uint8Array(await crypto.subtle.exportKey("raw", key)); const iv = crypto.getRandomValues(new Uint8Array(12)); const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, payload)); return `v${VERSION}.${toBase64Url(iv)}.${toBase64Url(rawKey)}.${toBase64Url(encrypted)}`; }
  async function decodeProposal(token) { const parts = String(token || "").replace(/^#/, "").split("."); if (parts.length !== 4 || parts[0] !== `v${VERSION}`) throw new Error("Некорректная или устаревшая ссылка"); const iv = fromBase64Url(parts[1]), rawKey = fromBase64Url(parts[2]), encrypted = fromBase64Url(parts[3]); const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["decrypt"]); const decrypted = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, encrypted)); return JSON.parse(new TextDecoder().decode(await decompress(decrypted))); }
  function loadSaved() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); } catch { return []; } }
  function saveProposal(data, token) { const saved = loadSaved(), item = { ...data, token, updatedAt: new Date().toISOString() }, index = saved.findIndex(entry => entry.id === item.id); if (index >= 0) saved[index] = item; else saved.unshift(item); localStorage.setItem(STORAGE_KEY, JSON.stringify(saved.slice(0, 100))); return item; }
  function removeProposal(id) { localStorage.setItem(STORAGE_KEY, JSON.stringify(loadSaved().filter(item => item.id !== id))); }
  function escapeText(value) { return String(value ?? "").trim(); }

  window.ProposalCore = { VERSION, STORAGE_KEY, sample, calculate, calculateScenario, number, formatNumber, formatMoney, formatDate, encodeProposal, decodeProposal, loadSaved, saveProposal, removeProposal, escapeText };
}());
