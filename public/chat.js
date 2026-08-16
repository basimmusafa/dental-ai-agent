const messagesEl = document.getElementById("messages");
const formEl = document.getElementById("chat-form");
const inputEl = document.getElementById("chat-input");

let history = [];

function addBubble(role, text) {
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.textContent = text;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return div;
}

addBubble("assistant", "Hi! I'm Aya, the clinic's AI receptionist. How can I help — book, cancel, or reschedule an appointment?");

formEl.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = inputEl.value.trim();
  if (!text) return;
  inputEl.value = "";
  addBubble("user", text);
  history.push({ role: "user", content: text });

  const pending = addBubble("pending", "Aya is typing...");
  formEl.querySelector("button").disabled = true;

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ history }),
    });
    const data = await res.json();
    pending.remove();
    if (data.error) {
      addBubble("assistant", `Error: ${data.error}`);
    } else {
      addBubble("assistant", data.reply);
      history.push({ role: "assistant", content: data.reply });
    }
  } catch (err) {
    pending.remove();
    addBubble("assistant", "Network error talking to the server.");
  } finally {
    formEl.querySelector("button").disabled = false;
    inputEl.focus();
  }
});
