
/* =====================================
   1. GET HTML ELEMENTS
===================================== */

const userInput = document.getElementById("userInput");
const sendBtn = document.getElementById("sendBtn");
const chatMessages = document.getElementById("chatMessages");
const newChatBtn = document.getElementById("newChatBtn");
const themeToggle = document.getElementById("themeToggle");
let welcomeScreen = document.getElementById("welcomeScreen");
const historyList = document.getElementById("historyList");
let currentConversationId = null;


/* =====================================
   2. SEND MESSAGE FUNCTION
===================================== */

async function sendMessage() {

    const message = userInput.value.trim();

    // Check whether the input is empty
    if (message === "" || sendBtn.disabled) {
        return;
    }

    // Remove the welcome screen
    if (welcomeScreen) {
        welcomeScreen.remove();
    }

    // Display user message
    addMessage(message, "user-message");

    // Clear the input box
    userInput.value = "";

    // Reset input height
    userInput.style.height = "auto";

    sendBtn.disabled = true;
    userInput.disabled = true;
    newChatBtn.disabled = true;
    const thinkingMessage = addMessage("Thinking...", "ai-message");
    thinkingMessage.classList.add("thinking-message");

    try {
        const response = await fetch("/api/chat", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                message,
                conversation_id: currentConversationId
            })
        });
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || `Request failed (${response.status}).`);
        }

        if (typeof data.reply !== "string") {
            throw new Error("The server returned an invalid response.");
        }

        addMessage(data.reply, "ai-message");
        currentConversationId = data.conversation_id;
        await loadConversations();
    } catch (error) {
        addMessage(`Unable to get a response: ${error.message}`, "ai-message");
    } finally {
        thinkingMessage.remove();
        sendBtn.disabled = false;
        userInput.disabled = false;
        newChatBtn.disabled = false;
        userInput.focus();
    }

}


/* =====================================
   3. ADD MESSAGE TO CHAT
===================================== */

function addMessage(message, className) {

    // Create a new message element
    const messageDiv = document.createElement("div");

    // Add CSS classes
    messageDiv.classList.add("message", className);

    // Safely display message text
    messageDiv.textContent = message;

    // Add message to chat area
    chatMessages.appendChild(messageDiv);

    // Scroll to the latest message
    chatMessages.scrollTop = chatMessages.scrollHeight;

    return messageDiv;

}


/* =====================================
   4. SEND BUTTON EVENT
===================================== */

sendBtn.addEventListener("click", sendMessage);


/* =====================================
   5. ENTER KEY TO SEND MESSAGE
===================================== */

userInput.addEventListener("keydown", function(event) {

    if (event.key === "Enter" && !event.shiftKey) {

        event.preventDefault();

        sendMessage();

    }

});


/* =====================================
   6. NEW CHAT FUNCTION
===================================== */

newChatBtn.addEventListener("click", function() {

    // Clear all messages
    chatMessages.innerHTML = "";
    currentConversationId = null;

    // Create a new welcome screen
    const newWelcome = document.createElement("div");

    newWelcome.className = "welcome-screen";

    newWelcome.innerHTML = `
        <div class="welcome-icon">✨</div>
        <h1>Hello, Welcome!</h1>
        <h2>What would you like to explore today?</h2>
        <p>
            I'm your personal AI assistant.
            Ask me questions, learn something new,
            explore ideas or get help with coding.
        </p>

        <div class="suggestions">

            <button class="suggestion-btn" type="button">
                <span>💻</span>
                <strong>Learn Programming</strong>
                <small>Explore Python and coding</small>
            </button>

            <button class="suggestion-btn" type="button">
                <span>🧠</span>
                <strong>Explore AI</strong>
                <small>Discover artificial intelligence</small>
            </button>

            <button class="suggestion-btn" type="button">
                <span>💡</span>
                <strong>Creative Ideas</strong>
                <small>Get new project ideas</small>
            </button>

        </div>
    `;

    chatMessages.appendChild(newWelcome);
    welcomeScreen = newWelcome;

    // Clear input
    userInput.value = "";

    // Reset input height
    userInput.style.height = "auto";

    // Reconnect suggestion button events
    connectSuggestionButtons();

});


/* =====================================
   7. SAVED CONVERSATIONS
===================================== */

async function loadConversations() {

    try {
        const response = await fetch("/api/conversations");
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || `Request failed (${response.status}).`);
        }

        historyList.replaceChildren();

        if (data.conversations.length === 0) {
            const emptyMessage = document.createElement("p");
            emptyMessage.className = "empty-history";
            emptyMessage.textContent = "Your conversations will appear here.";
            historyList.appendChild(emptyMessage);
            return;
        }

        data.conversations.forEach(function(conversation) {
            const button = document.createElement("button");
            button.className = "history-item";
            button.type = "button";
            button.textContent = conversation.title;
            button.addEventListener("click", function() {
                openConversation(conversation.id);
            });
            historyList.appendChild(button);
        });
    } catch (error) {
        historyList.replaceChildren();
        const errorMessage = document.createElement("p");
        errorMessage.className = "empty-history";
        errorMessage.textContent = `Unable to load conversations: ${error.message}`;
        historyList.appendChild(errorMessage);
    }

}


async function openConversation(conversationId) {

    if (sendBtn.disabled) {
        return;
    }

    sendBtn.disabled = true;
    userInput.disabled = true;
    newChatBtn.disabled = true;

    try {
        const response = await fetch(`/api/conversations/${encodeURIComponent(conversationId)}`);
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || `Request failed (${response.status}).`);
        }

        chatMessages.replaceChildren();
        welcomeScreen = null;
        currentConversationId = data.conversation.id;
        data.messages.forEach(function(message) {
            addMessage(
                message.content,
                message.role === "user" ? "user-message" : "ai-message"
            );
        });
    } catch (error) {
        addMessage(`Unable to open conversation: ${error.message}`, "ai-message");
    } finally {
        sendBtn.disabled = false;
        userInput.disabled = false;
        newChatBtn.disabled = false;
        userInput.focus();
    }

}

loadConversations();


/* =====================================
   8. SUGGESTION BUTTONS
===================================== */

function connectSuggestionButtons() {

    const suggestionButtons = document.querySelectorAll(".suggestion-btn");

    suggestionButtons.forEach(function(button) {

        button.addEventListener("click", function() {

            const suggestion = button.querySelector("strong").textContent;

            userInput.value = suggestion;

            userInput.focus();

        });

    });

}

// Connect initial suggestion buttons
connectSuggestionButtons();


/* =====================================
   9. DARK AND LIGHT THEME
===================================== */

themeToggle.addEventListener("click", function() {

    document.body.classList.toggle("light-theme");

    if (document.body.classList.contains("light-theme")) {

        themeToggle.textContent = "☀️ Switch to Dark Mode";

    } else {

        themeToggle.textContent = "🌙 Toggle Theme";

    }

});


/* =====================================
   10. AUTO-RESIZE TEXTAREA
===================================== */

userInput.addEventListener("input", function() {

    userInput.style.height = "auto";

    userInput.style.height = userInput.scrollHeight + "px";

});


/* =====================================
   11. INITIAL SETUP
===================================== */

console.log("Personal AI Chatbot JavaScript Loaded Successfully!");
