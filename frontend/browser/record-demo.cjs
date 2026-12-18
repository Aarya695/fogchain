// Run from frontend with the numeric loopback dev server and SAM already running.
const fs = require("node:fs");
const { chromium } = require("playwright");
const { expect } = require("@playwright/test");
const dir = "../docs/product/";
async function record(b, p) {
  const encoder = await b.newPage();
  await p.bringToFront();
  await encoder.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 840;
    const context = canvas.getContext("2d");
    const stream = canvas.captureStream(15);
    const recorder = new MediaRecorder(stream, {
      mimeType: "video/webm;codecs=vp8",
      videoBitsPerSecond: 1900000,
    });
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    window.draw = async (data) => {
      const i = new Image();
      i.src = "data:image/jpeg;base64," + data;
      await i.decode();
      context.drawImage(i, 0, 0, 1280, 840);
      if (recorder.state === "inactive") recorder.start();
    };
    window.finish = () =>
      new Promise((resolve) => {
        recorder.onstop = async () => {
          const blob = new Blob(chunks, { type: recorder.mimeType });
          stream.getTracks().forEach((t) => t.stop());
          const video = document.createElement("video");
          video.muted = true;
          video.src = URL.createObjectURL(blob);
          await video.play();
          await new Promise((r) => setTimeout(r, 900));
          const reader = new FileReader();
          reader.onload = () =>
            resolve({
              url: reader.result,
              width: video.videoWidth,
              frames: video.getVideoPlaybackQuality().totalVideoFrames,
            });
          reader.readAsDataURL(blob);
        };
        recorder.stop();
      });
  });
  const cdp = await p.context().newCDPSession(p);
  let drawing = false,
    frames = 0;
  cdp.on("Page.screencastFrame", async (e) => {
    await cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId });
    if (drawing) return;
    drawing = true;
    try {
      await encoder.evaluate((d) => window.draw(d), e.data);
      frames++;
    } finally {
      drawing = false;
    }
  });
  const start = Date.now();
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 85,
    maxWidth: 1280,
    maxHeight: 840,
    everyNthFrame: 2,
  });
  return async () => {
    await cdp.send("Page.stopScreencast");
    while (drawing) await p.waitForTimeout(50);
    const seconds = (Date.now() - start) / 1000;
    console.log({ seconds, frames });
    const data = await encoder.evaluate(() => window.finish());
    console.log("Decoded", data.width, data.frames);
    if (!data.frames || frames < 60 || data.width !== 1280)
      throw Error("Insufficient recording");
    fs.writeFileSync(
      dir + "walkthrough.webm",
      Buffer.from(data.url.split(",")[1], "base64"),
    );
    await encoder.close();
  };
}
async function run() {
  const b = await chromium.launch({
    channel: "chrome",
    args: [
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
    ],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1280, height: 840 } });
    const $ = (s) => p.locator(s),
      pause = (ms) => p.waitForTimeout(ms),
      click = async (s) => $(s).first().click(),
      top = () => p.evaluate(() => window.scrollTo(0, 0));
    const photo = async (name, fullPage = false) => {
      await p.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((i) => i.decode()));
      });
      await p.screenshot({
        path: dir + name + ".jpg",
        quality: 88,
        fullPage,
        mask: [$(".mission-strip strong:visible")],
      });
      console.log(name);
    };
    p.setDefaultTimeout(28000);
    p.on("pageerror", (err) => {
      throw err;
    });
    p.on("request", (r) => {
      if (r.method() === "POST") console.log("SAM", r.url().split("/").pop());
    });
    await p.goto("http://127.0.0.1:5173");
    await $(".connection-chip--online").waitFor();
    const stop = await record(b, p);
    await photo("desk");
    await pause(1500);
    await $(".switch button").last().click();
    await $(".pose-greeting").waitFor();
    await pause(1920);
    await photo("welcome");
    await pause(1100);
    await click(".start-mission");
    await pause(980);
    await click(".mission-card button");
    await $(".pose-concerned").waitFor();
    await pause(2100);
    await photo("incoming");
    await pause(1400);
    await click(".compare-button");
    await $(".quick-pick").waitFor();
    await pause(3000);
    await photo("recommended");
    await pause(2100);
    await $(".quick-pick button").filter({ hasText: "Hold" }).click();
    await pause(2000);
    await photo("holding");
    await pause(3400);
    await click(".quick-pick button");
    await pause(900);
    await click(".footage a");
    await pause(1900);
    await photo("choices");
    await click(".decision-actions button");
    await expect($(".approve-button")).toBeEnabled({ timeout: 20000 });
    await pause(1300);
    await photo("review");
    await pause(1500);
    await click(".approve-button");
    await pause(700);
    await photo("confirm");
    await pause(1700);
    await click("dialog .primary-button");
    await $(".scene-spark").waitFor();
    await pause(1650);
    await photo("recovery");
    await pause(4500);
    await click(".footage a");
    await pause(1800);
    await photo("receipt");
    await click(".driver-open");
    await $(".driver").waitFor();
    await pause(1500);
    await $(".language select").selectOption("hi");
    await pause(2000);
    await click(".driver button");
    await click(".switch button");
    await pause(1500);
    await $(".language select").selectOption("en");
    await pause(1800);
    await stop();
    await photo("overview");
    await click(".steps a[href='#review']");
    await photo("instructions");
    await p.setViewportSize({ width: 390, height: 844 });
    await click(".driver-open");
    await $(".driver").waitFor();
    await photo("driver", true);
    await $(".language select").selectOption("hi");
    await photo("driver-hi", true);
    await click(".driver button");
    await $(".switch button").last().click();
    await top();
    await pause(1900);
    await photo("winter-hi");
    await p.setViewportSize({ width: 1280, height: 840 });
    await p.goto("http://127.0.0.1:5173");
    await $(".connection-chip--online").waitFor();
    await click(".mission-card button");
    await $(".compare-button").waitFor();
    await photo("incident");
    await click(".compare-button");
    await $(".alternative-card").first().waitFor();
    await pause(500);
    await photo("comparison");
    await p.setViewportSize({ width: 390, height: 844 });
    await click(".steps a[href='#impact']");
    await photo("comparison-mobile");
    await top();
    await photo("incident-mobile");
    await p.setViewportSize({ width: 1280, height: 840 });
    await $("#budget-number").fill("0");
    await $(".switch button").last().click();
    await click(".compare-button");
    await $(".pose-explaining").waitFor();
    await pause(1550);
    await photo("zero-budget");
    for (const [i, id] of (process.env.FOGCHAIN_TEST_SESSIONS || "")
      .split(",")
      .filter(Boolean)
      .entries()) {
      await p.goto("http://127.0.0.1:5173");
      await $(".connection-chip--online").waitFor();
      await $("#session-id").fill(id);
      await click(".resume button");
      await expect($(".sample-row")).toHaveCount(27, { timeout: 20000 });
      await click(".samples summary");
      await $(".samples").evaluate((el) =>
        el.scrollIntoView({ block: "start" }),
      );
      await photo("sensitivity-" + i);
      if (i === 1) {
        await click(".compare-button");
        await $(".option").first().waitFor();
        await pause(500);
        await photo("larger");
      }
    }
  } finally {
    await b.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
