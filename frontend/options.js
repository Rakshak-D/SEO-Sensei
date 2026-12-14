import { answers, DEFAULT_APP, forgetOldToken, getApp, readAppAddress, setApp } from "./app.js";

const $ = (id) => document.getElementById(id);
const address = $("address");
const status = $("status");

function say(text, tone = "") {
  status.className = tone;
  status.textContent = text;
}

async function save() {
  const { origin, problem } = readAppAddress(address.value);
  address.setAttribute("aria-invalid", String(Boolean(problem)));
  if (problem) return say(problem, "is-bad");
  await setApp(origin);
  address.value = origin;
  say("Saved. Testing the address");
  if (await answers(origin)) say("Saved. Something is answering at that address.", "is-good");
  else say("Saved, but nothing answered there. Start the app, then test again.", "is-bad");
}

$("form").onsubmit = (event) => {
  event.preventDefault();
  void save();
};
$("reset").onclick = () => {
  address.value = DEFAULT_APP;
  void save();
};
void forgetOldToken();
address.value = await getApp();
