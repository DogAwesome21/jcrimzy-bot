"use strict";

const pollNumberEmojis = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];

const eightBallAnswers = [
  "Yes, definitely.",
  "No, not right now.",
  "Ask again in a bit.",
  "Absolutely.",
  "Most likely.",
  "Very unlikely.",
  "Signs point to yes.",
  "I would not count on it.",
  "Without a doubt.",
  "Better not tell you now.",
  "Focus and ask again.",
  "It is certain."
];

const SERVER_WIDE_PURGE_WINDOW_MS = 24 * 60 * 60 * 1000;

const absenceDayQuestion = "Which day can you not attend?";

const absenceReasonQuestion = "Why can you not attend this day?";

module.exports = {
  pollNumberEmojis,
  eightBallAnswers,
  SERVER_WIDE_PURGE_WINDOW_MS,
  absenceDayQuestion,
  absenceReasonQuestion
};
