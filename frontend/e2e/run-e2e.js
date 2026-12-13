/**
 * Browser end-to-end check for Pension Saathi.
 *   node e2e/run-e2e.js            (app on http://localhost:3000, backend behind it)
 *   BASE=https://... node e2e/run-e2e.js
 * Prints PASS/FAIL per case and exits non-zero on any failure.
 * Screenshots go to e2e/shots/.
 */
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");

const BASE = process.env.BASE || "http://localhost:3000";
const FIX = path.join(__dirname, "..", "..", "docs", "test-fixtures", "personas");
const SHOTS = path.join(__dirname, "shots");
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const consoleErrors = [];
const serverErrors = [];

async function check(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ name, ok: false, error: String(e.message || e).split("\n")[0] });
    console.log(`FAIL  ${name}\n      ${String(e.message || e).split("\n")[0]}`);
  }
}
const must = (cond, msg) => { if (!cond) throw new Error(msg); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  ctx.on("page", watch);
  function watch(p) {
    p.on("console", (m) => { if (m.type() === "error") consoleErrors.push(`${p.url()} :: ${m.text()}`); });
    p.on("response", (r) => { if (r.status() >= 500) serverErrors.push(`${r.status()} ${r.url()}`); });
  }
  const page = await ctx.newPage();

  const home = async (lang) => {
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    if (lang) await page.getByRole("radio", { name: lang }).first().click();
  };
  const waitPlan = () => page.getByRole("tab").first().waitFor({ timeout: 120000 });
  const typeTurn = async (text) => {
    if (!(await page.getByPlaceholder(/लिखकर|రాసి|Type instead/).isVisible().catch(() => false)))
      await page.getByRole("button", { name: /लिखकर बताएँ|రాసి చెప్పండి|Type instead/ }).click();
    const box = page.getByPlaceholder(/लिखकर|రాసి|Type instead/);
    await box.fill(text);
    await box.press("Enter");
    await page.waitForTimeout(400);
    await page.waitForFunction(() => !document.querySelector("main svg.animate-spin"), null, { timeout: 60000 }).catch(() => {});
  };
  const reply = () => page.locator("main p.text-xl").first().innerText();

  // 1 ── legacy agent dashboard
  await check("1. /dashboard/demo-widow loads with no console errors and no 500s", async () => {
    const before = consoleErrors.length + serverErrors.length;
    const r = await page.goto(BASE + "/dashboard/demo-widow", { waitUntil: "networkidle" });
    must(r.status() < 400, `status ${r.status()}`);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(SHOTS, "1-dashboard.png") });
    const errs = consoleErrors.slice().concat(serverErrors);
    must(errs.length === before, `errors: ${errs.slice(before).join(" | ")}`);
  });

  // 2 ── three languages, one-breath story typed in (the mic needs a real voice)
  for (const [lang, label, story, expect] of [
    ["hi", "हिंदी", "मेरा नाम गीता है। मैं राजस्थान के जयपुर ज़िले में रहती हूँ, उम्र 35 साल। मेरे पति किसान थे, पिछले साल गुज़र गए। दो बच्चे हैं।", /₹|योजना/],
    ["te", "తెలుగు", "నా పేరు పద్మ. నా భర్త రైతు, గత నెల చనిపోయారు. మాది తెలంగాణ, వరంగల్ జిల్లా. నా వయస్సు 42 ఏళ్ళు. ఇద్దరు పిల్లలు.", /₹|పథక/],
    ["en", "English", "My name is Mary. I live in Mysuru district, Karnataka, I am 45. My husband was a driver and died last year. I have one daughter aged 14.", /₹|scheme/i],
  ]) {
    await check(`2. ${lang}: speak-or-type story → consent → plan in ${label}`, async () => {
      await home(label);
      const h1 = await page.locator("h1").innerText();
      must(h1.length > 10, "no headline");
      await page.getByRole("button", { name: /दबाइए और|నొక్కి మీ|Tap & speak/ }).first().click();
      await page.waitForTimeout(1500);
      await page.getByRole("button", { name: /^(हाँ, मैं सहमत हूँ|అవును, నేను ఒప్పుకుంటున్నాను|Yes, I agree)$/ }).first().click();
      await page.waitForTimeout(1500);
      await typeTurn(story);
      for (let i = 0; i < 7 && !(await page.getByRole("tab").first().isVisible().catch(() => false)); i++) {
        const dunno = page.getByRole("button", { name: /पता नहीं|తెలియదు|Don't know/ }).first();
        if (await dunno.isVisible().catch(() => false)) await dunno.click(); else await typeTurn({ hi: "पता नहीं", te: "తెలియదు", en: "don't know" }[lang]);
        await page.waitForTimeout(1200);
      }
      await waitPlan();
      const body = await page.locator("main").innerText();
      must(expect.test(body), "plan text missing");
      await page.screenshot({ path: path.join(SHOTS, `2-${lang}-plan.png`), fullPage: true });
    });
  }

  // 3 ── one-click personas
  for (const name of ["Sunita", "Lakshmi"]) {
    await check(`3. Persona ${name}: one click → money plan with schemes`, async () => {
      await home();
      await page.getByRole("button", { name: new RegExp(name) }).click();
      await waitPlan();
      const cards = await page.locator("main div[role=button] .font-serif.text-2xl").count();
      must(cards >= 2, `only ${cards} scheme amounts shown`);
      await page.screenshot({ path: path.join(SHOTS, `3-${name}.png`), fullPage: true });
    });
  }

  // 4 ── graduate ex-private persona: money + Second Innings + resume
  await check("4. Kavita (graduate, ex-private): EPF pension + insurance, govt age relaxation, private jobs, resume", async () => {
    await home();
    await page.getByRole("button", { name: /Kavita/ }).click();
    await waitPlan();
    const money = await page.locator("main").innerText();
    must(/EPS|ईपीएस|EPFO/.test(money), "EPF family pension missing");
    must(/जीवन ज्योति|PMJJBY/.test(money), "PMJJBY insurance missing");
    await page.getByRole("tab").nth(1).click();
    await page.getByText(/SSC CGL/).first().waitFor({ timeout: 60000 });
    const jobs = await page.locator("main").innerText();
    must(/35|38|40/.test(jobs), "widow age relaxation not explained");
    must(/Tally|अकाउंटेंट/.test(jobs), "private accounting role missing");
    await page.screenshot({ path: path.join(SHOTS, "4-kavita-career.png"), fullPage: true });
    const [resume] = await Promise.all([
      ctx.waitForEvent("page"),
      page.getByRole("button", { name: /^(बायोडाटा बनाएँ|Build my resume)$/ }).click(),
    ]);
    await resume.getByText("B.Com").waitFor({ timeout: 30000 });
    must(await resume.getByText("Tally Prime").first().isVisible(), "resume skills missing");
    await resume.screenshot({ path: path.join(SHOTS, "4-resume.png"), fullPage: true });
    await resume.close();
  });

  // 5 ── missing fact → Saathi pauses and asks, then continues
  await check("5. Missing facts: Saathi pauses to ask, then resumes to the plan", async () => {
    await home("हिंदी");
    await page.getByRole("button", { name: /दबाइए और/ }).first().click();
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: /^हाँ, मैं सहमत हूँ$/ }).first().click();
    await page.waitForTimeout(1200);
    await typeTurn("मेरे पति किसान थे, पिछले साल गुज़र गए।");
    const q1 = await reply();
    must(!(await page.getByRole("tab").first().isVisible().catch(() => false)), "jumped to results without state/age");
    must(/राज्य|कहाँ|उम्र|ज़िला|state/i.test(q1), `did not ask for missing fact: ${q1}`);
    await typeTurn("राजस्थान, जयपुर");
    const q2 = await reply();
    must(q2 !== q1, "same question repeated");
    for (const a of ["35", "दो", "बेटा 10 साल, बेटी 6 साल", "पता नहीं", "पता नहीं", "पता नहीं", "पता नहीं", "पता नहीं", "पता नहीं", "पता नहीं"]) {
      if (await page.getByRole("tab").first().isVisible().catch(() => false)) break;
      await typeTurn(a);
    }
    await waitPlan();
  });

  // 6 ── bad photos and a name mismatch
  await check("6. Junk/blurry upload handled (no 500) and Anita vs Sunita mismatch → affidavit", async () => {
    await home();
    await page.getByRole("button", { name: /Sunita/ }).click();
    await waitPlan();
    await page.getByRole("button", { name: /कागज़ जोड़ें/ }).click();
    await page.waitForTimeout(800);
    const before = serverErrors.length;
    const c0 = consoleErrors.length;
    const junk = path.join(SHOTS, "junk.jpg");
    fs.writeFileSync(junk, "not really a photo");
    await page.getByRole("button", { name: /^आधार/ }).click();
    await page.locator('input[type="file"]').setInputFiles(junk);
    await page.getByText(/फ़ोटो|photo/i).last().waitFor();
    await page.waitForTimeout(2500);
    const err = await page.locator("main .bg-red-50").first().innerText().catch(() => "");
    must(/फ़ोटो|photo|साफ़|retake/i.test(err), `no friendly retake message: "${err}"`);
    must(serverErrors.length === before, "server returned 500");
    // The browser logs the deliberate 400 ("please retake") — that one is expected.
    for (let i = consoleErrors.length - 1; i >= c0; i--) if (/status of 400/.test(consoleErrors[i])) consoleErrors.splice(i, 1);
    // Two real papers with different names
    await page.getByRole("button", { name: /^आधार/ }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(FIX, "bihar-rural-laborer", "aadhaar_widow.jpg"));
    await page.waitForTimeout(8000);
    await page.getByRole("button", { name: /^पासबुक/ }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(FIX, "telangana-farmer", "bank_passbook_widow.jpg"));
    await page.getByRole("button", { name: /शपथ-पत्र/ }).waitFor({ timeout: 90000 });
    await page.getByRole("button", { name: /शपथ-पत्र/ }).click();
    await page.getByText(/declar|घोषणा|शपथ|same person|एक ही/i).first().waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(SHOTS, "6-affidavit.png"), fullPage: true });
    must(serverErrors.length === before, "server returned 500");
  });

  // 7 ── privacy at rest (local backend only)
  await check("7. Papers are encrypted in the database (no plaintext names or Aadhaar numbers)", async () => {
    const db = process.env.DB || path.join(__dirname, "..", "..", "backend", "data", "pension_saathi.db");
    if (!fs.existsSync(db)) throw new Error(`database not found at ${db} (set DB=...)`);
    const out = execFileSync("python3", ["-c", `
import sqlite3,sys,re
con=sqlite3.connect(sys.argv[1])
rows=[r[0] or '' for r in con.execute("select extracted_data from documents")]
plain=[r for r in rows if r and not r.startswith('enc-gcm:')]
aadhaar=[r for r in rows if re.search(r'\\d{4}\\s?\\d{4}\\s?\\d{4}', r)]
print(len(rows), len(plain), len(aadhaar))`, db]).toString().trim().split(" ").map(Number);
    must(out[0] > 0, "no documents stored to check");
    must(out[1] === 0, `${out[1]} documents stored as plain JSON`);
    must(out[2] === 0, `${out[2]} rows contain a 12-digit Aadhaar-like number`);
  });

  // 11 ── one of the four new languages, end to end in the browser
  await check("11. Tamil: pick it from +4, consent with ஆம், tell the story, reach the plan", async () => {
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await page.getByLabel("More languages").first().selectOption("ta");
    await page.waitForTimeout(500);
    const h1 = await page.locator("h1").innerText();
    must(/[\u0B80-\u0BFF]/.test(h1), "headline not in Tamil");
    await page.locator("main button.orb-glow, main button[aria-label]").filter({ has: page.locator("svg") }).first();
    await page.locator("main button.rounded-full.text-white.ring-4").first().click();
    await page.waitForTimeout(1500);
    await page.getByRole("button", { name: /^ஆம், ஒப்புக்கொள்கிறேன்$/ }).first().click();
    await page.waitForTimeout(1500);
    const typeBtn = page.locator("main button", { hasText: /./ }).filter({ has: page.locator("svg") }).last();
    if (!(await page.locator("main input").isVisible().catch(() => false))) await typeBtn.click();
    const box = page.locator("main input");
    await box.fill("என் பெயர் செல்வி. நான் தமிழ்நாடு மதுரை மாவட்டத்தில் வசிக்கிறேன். என் வயது 40. என் கணவர் விவசாயி, கடந்த மாதம் இறந்துவிட்டார். எனக்கு இரண்டு குழந்தைகள்.");
    await box.press("Enter");
    for (let i = 0; i < 8 && !(await page.getByRole("tab").first().isVisible().catch(() => false)); i++) {
      await page.waitForTimeout(1500);
      const d = page.getByRole("button", { name: /^தெரியவில்லை$/ }).first();
      if (await d.isVisible().catch(() => false)) await d.click();
      else if (await box.isVisible().catch(() => false)) { await box.fill("தெரியவில்லை"); await box.press("Enter"); }
    }
    await waitPlan();
    const body = await page.locator("main").innerText();
    must(/[\u0B80-\u0BFF]/.test(body), "plan not in Tamil");
    await page.screenshot({ path: path.join(SHOTS, "11-tamil.png"), fullPage: true });
  });

  // 9 ── Saathi says back what it heard (STT heard "Suna" for "Sunita")
  await check("9. Saathi shows and says what it understood, and she can correct it by voice", async () => {
    await home("हिंदी");
    await page.getByRole("button", { name: /दबाइए और/ }).first().click();
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: /^हाँ, मैं सहमत हूँ$/ }).first().click();
    await page.waitForTimeout(1200);
    await typeTurn("मेरा नाम सुना है और मेरे पति काम रमेश है और वह किसान थे और बच्चे दो है");
    await page.getByText("साथी ने यह समझा").waitFor({ timeout: 60000 });
    must(/सुना|Suna/.test(await reply()), "reply does not repeat the heard name");
    await typeTurn("मेरा नाम सुनीता है, मैं राजस्थान के जयपुर से हूँ");
    await page.getByText(/सुनीता|Sunita/).first().waitFor({ timeout: 60000 });
    await page.screenshot({ path: path.join(SHOTS, "9-heard.png") });
  });

  // 10 ── tap a scheme: step-by-step guide, read out fully
  await check("10. Tapping a scheme opens a step-by-step guide and the full guide plays", async () => {
    await home();
    await page.getByRole("button", { name: /Sunita/ }).click();
    await waitPlan();
    const before = serverErrors.length;
    const tts = [];
    const onResp = (r) => { if (r.url().includes("/voice/tts")) tts.push(r.status()); };
    page.on("response", onResp);
    await page.getByText(/मिशन वात्सल्य/).first().click();
    const dlg = page.getByRole("dialog");
    await dlg.waitFor({ timeout: 60000 });
    const txt = await dlg.innerText();
    must(/कागज़ तैयार/.test(txt) && /कहाँ जाएँ/.test(txt) && /क्या करें/.test(txt), "guide steps missing");
    await dlg.getByRole("button", { name: /पूरा तरीका सुनिए/ }).click();
    await page.waitForTimeout(12000);
    page.off("response", onResp);
    await page.screenshot({ path: path.join(SHOTS, "10-guide.png") });
    must(serverErrors.length === before, "server error while playing the guide");
    must(tts.length === 0 || tts.every((s) => s === 200 || s === 204), `voice requests failed: ${tts.join(",")}`);
  });

  // 8 ── nothing broke anywhere
  await check("8. Whole run: zero browser console errors and zero server 500s", async () => {
    for (const p of ["/about", "/counter"]) await page.goto(BASE + p, { waitUntil: "networkidle" });
    must(serverErrors.length === 0, serverErrors.join(" | "));
    must(consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
  });

  await browser.close();
  fs.writeFileSync(path.join(__dirname, "results.json"), JSON.stringify({ base: BASE, at: new Date().toISOString(), results, consoleErrors, serverErrors }, null, 2));
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
