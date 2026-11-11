"use strict";

class BoundedMap extends Map {
  constructor(maxSize = 5000) {
    super();
    this.maxSize = maxSize;
  }

  set(key, value) {
    if (this.has(key)) super.delete(key);
    super.set(key, value);
    while (this.size > this.maxSize) {
      super.delete(this.keys().next().value);
    }
    return this;
  }
}

module.exports = { BoundedMap };
