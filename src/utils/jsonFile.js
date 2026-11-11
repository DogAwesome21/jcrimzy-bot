"use strict";

const fs = require("node:fs");
const path = require("node:path");

class StateFileError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = "StateFileError";
    if (cause) this.cause = cause;
  }
}

const readJsonStrict = (file) => {
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") return null;
    throw new StateFileError(`Cannot read state file ${file}: ${error.message}`, error);
  }

  try {
    return JSON.parse(raw);
  } catch (error) {
    const backup = `${file}.corrupt-${Date.now()}`;
    try {
      fs.copyFileSync(file, backup);
    } catch {

    }
    throw new StateFileError(
      `State file ${file} contains invalid JSON (${error.message}). ` +
        `A copy was saved as ${backup}. The file was NOT modified and the bot will not start ` +
        "with empty data. Restore a good copy or repair the JSON, then restart.",
      error
    );
  }
};

const writeJsonAtomic = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
};

module.exports = { StateFileError, readJsonStrict, writeJsonAtomic };
