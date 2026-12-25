(() => {
  "use strict";
  const API_BASE = (window.APP_CONFIG && window.APP_CONFIG.API_BASE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
  const $ = id => document.getElementById(id);
  const status = $("api-status"), message = $("form-message"), form = $("request-form");
  const translations = { "hi-IN":"Hindi", "en-IN":"English", "ta-IN":"Tamil", "te-IN":"Telugu", "bn-IN":"Bengali", "mr-IN":"Marathi", "gu-IN":"Gujarati", "kn-IN":"Kannada", "ml-IN":"Malayalam", "pa-IN":"Punjabi", "od-IN":"Odia" };
  let recorder = null, chunks = [], timer = null, elapsed = 0, transcribing = false, drafting = false;
  async function request(path, options) {
    let response;
    try { response = await fetch(`${API_BASE}${path}`, options); }
    catch (_) { throw new Error("Can’t reach NagarSeva’s service. Check that the backend is running and try again."); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = typeof data.detail === "string" ? data.detail : "";
      if (response.status === 429) throw new Error(detail || "The service rate limit was reached (HTTP 429). Wait briefly, then try again.");
      throw new Error(detail || `The service returned HTTP ${response.status}. Please try again.`);
    }
    return data;
  }
  async function checkHealth() {
    try {
      const data = await request("/health");
      status.className = `status ${data.status === "ok" ? "online" : "offline"}`;
      status.lastElementChild.textContent = data.status === "ok" ? (data.sarvam_configured ? "Service ready" : "Service ready · AI not configured") : "Service unavailable";
    } catch (_) { status.className = "status offline"; status.lastElementChild.textContent = "Service unavailable"; }
  }
  function formatTime(seconds) { return `00:${String(seconds).padStart(2, "0")}`; }
  function stopTimer() { clearInterval(timer); timer = null; }
  async function transcribe(blob, filename) {
    if (transcribing) return;
    transcribing = true;
    const recordButton = $("record-button"), fileInput = $("audio-file"), draftButton = $("draft-button");
    recordButton.disabled = true; fileInput.disabled = true; draftButton.disabled = true;
    message.className = "message"; message.textContent = "Transcribing audio…";
    const data = new FormData();
    data.append("audio", blob, filename);
    data.append("language_code", $("source-language").value);
    try {
      const result = await request("/api/transcribe", { method: "POST", body: data });
      $("transcript").value = result.transcript || ""; updateCount();
      const languagePill = $("detected-language");
      const languageCode = result.language_code;
      languagePill.textContent = languageCode && languageCode !== "unknown"
        ? `Detected from audio: ${translations[languageCode] || languageCode} (${languageCode})`
        : "Spoken language not detected";
      languagePill.classList.remove("hidden");
      message.textContent = "Transcript added — review and edit it before continuing."; message.classList.add("success");
    } catch (error) { message.textContent = error.message; }
    finally { transcribing = false; recordButton.disabled = false; fileInput.disabled = false; draftButton.disabled = drafting; }
  }
  $("record-button").addEventListener("click", async () => {
    if (recorder && recorder.state === "recording") { recorder.stop(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      message.textContent = "Audio recording is not available in this browser. Upload a recording or type your concern instead."; return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(type => MediaRecorder.isTypeSupported(type));
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunks = []; elapsed = 0; $("record-time").textContent = formatTime(elapsed);
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        stopTimer(); stream.getTracks().forEach(track => track.stop());
        $("record-button").classList.remove("recording"); $("record-button").setAttribute("aria-label", "Start recording"); $("record-label").textContent = "Tap to speak";
        const audioBlob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        transcribe(audioBlob, `recording.${(audioBlob.type.split("/")[1] || "webm").split(";")[0]}`);
      };
      recorder.start(); $("record-button").classList.add("recording"); $("record-button").setAttribute("aria-label", "Stop recording"); $("record-label").textContent = "Tap to stop";
      timer = setInterval(() => { elapsed++; $("record-time").textContent = formatTime(elapsed); if (elapsed >= 60 && recorder.state === "recording") recorder.stop(); }, 1000);
      message.textContent = "Recording… Speak clearly and include the location if you can.";
    } catch (_) { message.textContent = "Microphone access was unavailable. Allow microphone access or upload an audio file."; }
  });
  $("audio-file").addEventListener("change", event => {
    const file = event.target.files[0]; if (!file) return;
    if (!file.type.startsWith("audio/")) { message.textContent = "Choose a valid audio file."; event.target.value = ""; return; }
    if (file.size > 25 * 1024 * 1024) { message.textContent = "Audio files must be 25 MB or smaller."; event.target.value = ""; return; }
    $("audio-name").textContent = `Selected: ${file.name}`; transcribe(file, file.name);
  });
  function updateCount() { $("char-count").textContent = $("transcript").value.length; }
  $("transcript").addEventListener("input", updateCount);
  form.addEventListener("submit", async event => {
    event.preventDefault(); message.className = "message"; message.textContent = "";
    if (transcribing || drafting) { message.textContent = "Wait for the current request to finish before continuing."; return; }
    const transcript = $("transcript").value.trim();
    if (!transcript) { message.textContent = "Add a description by speaking, uploading audio, or typing in the box."; $("transcript").focus(); return; }
    drafting = true;
    const button = $("draft-button");
    $("record-button").disabled = true; $("audio-file").disabled = true;
    button.disabled = true; button.textContent = "Preparing your draft…";
    const docType = form.querySelector('input[name="doc_type"]:checked').value;
    try {
      const result = await request("/api/draft-grievance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transcript, doc_type: docType, target_language: $("target-language").value, city_or_authority: [$("city").value.trim(), $("authority").value.trim()].filter(Boolean).join(", ") }) });
      $("source-title").textContent = "English Draft";
      $("target-title").textContent = `Regional Language Draft (${translations[$("target-language").value] || $("target-language").value})`;
      $("source-draft").textContent = result.english_draft || result.source_draft || "";
      $("target-draft").textContent = result.regional_draft || result.regional_language_draft || result.translated_draft || "";
      const summary = result.summary && typeof result.summary === "object" && !Array.isArray(result.summary) ? result.summary : {};
      const labels = [["issue", "Issue"], ["location", "Location"], ["urgency", "Urgency"], ["department", "Department"]];
      $("summary-chips").replaceChildren(...labels.map(([key, label]) => {
        const chip = document.createElement("span"), heading = document.createElement("strong"), value = document.createElement("span");
        chip.className = "chip"; heading.textContent = `${label}:`;
        value.textContent = typeof summary[key] === "string" && summary[key].trim() ? summary[key] : "Not specified";
        chip.append(heading, value);
        return chip;
      }));
      const missing = $("missing-fields"); $("missing-list").replaceChildren(...(result.missing_fields || []).map(text => { const item = document.createElement("li"); item.textContent = text; return item; }));
      missing.classList.toggle("hidden", !(result.missing_fields || []).length);
      $("results").classList.remove("hidden"); $("results").scrollIntoView({ behavior: "smooth", block: "start" }); message.textContent = "Draft prepared. Please review before using it."; message.classList.add("success");
    } catch (error) { message.textContent = error.message; }
    finally {
      drafting = false; button.disabled = false; button.innerHTML = 'Prepare my draft <span aria-hidden="true">→</span>';
      $("record-button").disabled = false; $("audio-file").disabled = false;
    }
  });
  document.querySelectorAll(".copy-button").forEach(button => button.addEventListener("click", async () => {
    const text = $(button.dataset.copy).textContent;
    try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; setTimeout(() => button.textContent = "Copy", 1500); }
    catch (_) { message.textContent = "Could not copy automatically. Select and copy the draft text."; }
  }));
  $("download-button").addEventListener("click", () => {
    const content = `NagarSeva — Draft for review\n\n${$("source-title").textContent}\n\n${$("source-draft").textContent}\n\n${$("target-title").textContent}\n\n${$("target-draft").textContent}\n`;
    const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" })); link.download = "nagar-seva-drafts.txt"; link.click(); URL.revokeObjectURL(link.href);
  });
  $("read-button").addEventListener("click", async () => {
    const button = $("read-button"), originalText = button.textContent;
    button.disabled = true; button.textContent = "Preparing audio…";
    try {
      let response;
      try {
        response = await fetch(`${API_BASE}/api/read-aloud`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: $("target-draft").textContent, language_code: $("target-language").value })
        });
      } catch (_) { throw new Error("Can’t reach NagarSeva’s service. Check that the backend is running and try again."); }
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.detail || `The service returned HTTP ${response.status}. Please try again.`);
      }
      const audioUrl = URL.createObjectURL(await response.blob());
      const audio = new Audio(audioUrl);
      try {
        await new Promise((resolve, reject) => {
          audio.onended = resolve;
          audio.onerror = reject;
          audio.play().catch(reject);
        });
      } finally { URL.revokeObjectURL(audioUrl); }
    } catch (error) { message.textContent = error.message; }
    finally { button.disabled = false; button.textContent = originalText; }
  });
  checkHealth(); setInterval(checkHealth, 30000);
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("./sw.js").catch(() => {});
})();
