var util = require('util');

// Written in 2014. Relies on util.is* helpers that newer Node versions removed.

exports.flatten = function flatten(arr) {
  if (!util.isArray(arr)) throw new TypeError('expected an array');
  return arr.reduce(function (acc, x) {
    return acc.concat(util.isArray(x) ? flatten(x) : x);
  }, []);
};

exports.titleCase = function titleCase(s) {
  if (!util.isString(s)) throw new TypeError('expected a string');
  return s.replace(/\w\S*/g, function (w) {
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  });
};

exports.sum = function sum(list) {
  return list.reduce(function (a, b) {
    return a + (util.isNumber(b) ? b : 0);
  }, 0);
};
