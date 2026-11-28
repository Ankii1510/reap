var assert = require('assert');
var lib = require('../index');

describe('dead-lib-fixture', function () {
  it('flattens nested arrays', function () {
    assert.deepStrictEqual(lib.flatten([1, [2, [3, 4]], 5]), [1, 2, 3, 4, 5]);
  });

  it('rejects non-arrays in flatten', function () {
    assert.throws(function () { lib.flatten('x'); }, TypeError);
  });

  it('title-cases words', function () {
    assert.strictEqual(lib.titleCase('hello wORLD'), 'Hello World');
  });

  it('rejects non-strings in titleCase', function () {
    assert.throws(function () { lib.titleCase(5); }, TypeError);
  });

  it('sums numbers and ignores other values', function () {
    assert.strictEqual(lib.sum([1, 2, 'x', 3]), 6);
  });
});
