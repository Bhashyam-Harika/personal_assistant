import os
import sqlite3
import uuid
from contextlib import contextmanager
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
from google import genai
from google.genai.errors import APIError
from httpx2 import RequestError


app = Flask(__name__)

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

DATABASE_PATH = BASE_DIR / "instance" / "chat_history.sqlite3"
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-helium")


@contextmanager
def get_connection():
    connection = sqlite3.connect(DATABASE_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def initialize_database():
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    with get_connection() as connection:
        connection.execute("""
            CREATE TABLE IF NOT EXISTS conversations (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)
        connection.execute("""
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conversation_id TEXT NOT NULL REFERENCES conversations(id)
                    ON DELETE CASCADE,
                role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
                content TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)
        connection.execute("""
            CREATE INDEX IF NOT EXISTS messages_conversation_id_idx
            ON messages(conversation_id, id)
        """)


initialize_database()


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/api/conversations", methods=["GET"])
def list_conversations():
    with get_connection() as connection:
        conversations = connection.execute("""
            SELECT id, title, updated_at
            FROM conversations
            ORDER BY updated_at DESC, created_at DESC
        """).fetchall()

    return jsonify({"conversations": [dict(row) for row in conversations]})


@app.route("/api/conversations/<conversation_id>", methods=["GET"])
def get_conversation(conversation_id):
    with get_connection() as connection:
        conversation = connection.execute(
            "SELECT id, title FROM conversations WHERE id = ?",
            (conversation_id,),
        ).fetchone()
        if conversation is None:
            return jsonify({"error": "Conversation not found"}), 404

        messages = connection.execute("""
            SELECT role, content, created_at
            FROM messages
            WHERE conversation_id = ?
            ORDER BY id
        """, (conversation_id,)).fetchall()

    return jsonify({
        "conversation": dict(conversation),
        "messages": [dict(row) for row in messages],
    })


@app.route("/api/chat", methods=["POST"])
def chat():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "A JSON request body is required"}), 400

    user_message = data.get("message")
    if not isinstance(user_message, str) or not user_message.strip():
        return jsonify({"error": "Message cannot be empty"}), 400
    user_message = user_message.strip()

    conversation_id = data.get("conversation_id")
    if conversation_id is not None and not isinstance(conversation_id, str):
        return jsonify({"error": "Invalid conversation ID"}), 400

    if not os.getenv("GEMINI_API_KEY"):
        load_dotenv(BASE_DIR / ".env", override=True)
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        return jsonify({
            "error": "Set the GEMINI_API_KEY environment variable to enable Gemini."
        }), 503

    with get_connection() as connection:
        if conversation_id:
            conversation = connection.execute(
                "SELECT id FROM conversations WHERE id = ?",
                (conversation_id,),
            ).fetchone()
            if conversation is None:
                return jsonify({"error": "Conversation not found"}), 404

            previous_messages = connection.execute("""
                SELECT role, content
                FROM messages
                WHERE conversation_id = ?
                ORDER BY id
            """, (conversation_id,)).fetchall()
        else:
            conversation_id = str(uuid.uuid4())
            previous_messages = []

    interaction_input = [
        {
            "type": "user_input" if message["role"] == "user" else "model_output",
            "content": [{"type": "text", "text": message["content"]}],
        }
        for message in previous_messages
    ]
    interaction_input.append({
        "type": "user_input",
        "content": [{"type": "text", "text": user_message}],
    })

    try:
        client = genai.Client(api_key=api_key)
        interaction = client.interactions.create(
            model=GEMINI_MODEL,
            input=interaction_input,
            generation_config={"thinking_level": "minimal"},
            store=False,
        )
    except (APIError, RequestError):
        app.logger.exception("Gemini request failed")
        return jsonify({
            "error": "Gemini could not answer this message. Check your connection, API key, and model, then try again."
        }), 502

    reply = (interaction.output_text or "").strip()
    if not reply:
        app.logger.error("Gemini returned an empty response")
        return jsonify({"error": "Gemini returned an empty response"}), 502

    with get_connection() as connection:
        is_new_conversation = connection.execute(
            "SELECT 1 FROM conversations WHERE id = ?",
            (conversation_id,),
        ).fetchone() is None

        if is_new_conversation:
            title = user_message.replace("\n", " ")[:60]
            connection.execute(
                "INSERT INTO conversations (id, title) VALUES (?, ?)",
                (conversation_id, title),
            )

        connection.executemany("""
            INSERT INTO messages (conversation_id, role, content)
            VALUES (?, ?, ?)
        """, [
            (conversation_id, "user", user_message),
            (conversation_id, "assistant", reply),
        ])
        connection.execute(
            "UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (conversation_id,),
        )

    return jsonify({"reply": reply, "conversation_id": conversation_id})


if __name__ == "__main__":
    app.run(debug=True)
