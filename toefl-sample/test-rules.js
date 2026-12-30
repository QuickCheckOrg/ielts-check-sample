const fs = require("node:fs");
const path = require("node:path");
const { rules } = JSON.parse(fs.readFileSync(path.join(__dirname, "../database.rules.json"), "utf8"));

/* A small evaluator for the rule features used by class pages; the Firebase emulator remains the full check. */
const at = (value, keys) => keys.reduce((node, key) => node?.[key], value);
const snap = (root, keys) => {
    const value = at(root, keys) ?? null;
    return {
        val: () => value, exists: () => value !== null, isString: () => typeof value === "string", isNumber: () => typeof value === "number",
        isBoolean: () => typeof value === "boolean", hasChildren: names => value !== null && typeof value === "object" && (names || Object.keys(value)).every(name => value[name] !== undefined),
        child: name => snap(root, [...keys, ...String(name).split("/")]), parent: () => snap(root, keys.slice(0, -1))
    };
};
function evaluate(rule, vars, before, after, keys, auth, now) {
    const source = rule.replace(/\.val\(\)\.length/g, ".val().length").replace(/\.matches\((\/.*?\/)\)/g, ".match($1) !== null").replace(/beginsWith/g, "startsWith");
    const scope = { ...vars, auth, now, root: snap(before, []), data: snap(before, keys), newData: snap(after, keys) };
    try { return Boolean(new Function(...Object.keys(scope), `return (${source});`)(...Object.values(scope))); } catch { return false; }
}
function walk(keys) {
    const steps = [{ node: rules, vars: {}, keys: [] }];
    for (const key of keys) {
        const { node, vars, keys: done } = steps.at(-1);
        const wild = Object.keys(node).find(name => name.startsWith("$"));
        const next = node[key] ?? (wild && node[wild]);
        if (!next) break;
        steps.push({ node: next, vars: node[key] ? vars : { ...vars, [wild]: key }, keys: [...done, key] });
    }
    return steps;
}
/* Pass a uid, or { uid, token } when a rule reads the sign-in token. */
const signedIn = auth => !auth ? null : typeof auth === "string" ? { uid: auth, token: {} } : auth;
const can = (kind, uid, before, after, target) => walk(target).some(step => step.node[kind] &&
    evaluate(step.node[kind], step.vars, before, after, step.keys, signedIn(uid), NOW));
function valid(before, after, keys, uid) {
    for (const step of walk(keys)) if (step.keys.length < keys.length && step.node[".validate"] && at(after, step.keys) !== undefined
        && !evaluate(step.node[".validate"], step.vars, before, after, step.keys, signedIn(uid), NOW)) return false;
    const check = path => {
        const step = walk(path).at(-1), value = at(after, path);
        if (value === undefined || value === null) return true;
        if (step.keys.length !== path.length) return true;
        const rule = step.node[".validate"];
        if (rule === false || rule && !evaluate(rule, step.vars, before, after, path, signedIn(uid), NOW)) return false;
        return typeof value !== "object" || Object.keys(value).every(key => check([...path, key]));
    };
    return check(keys);
}
const NOW = 1000;
module.exports = { can, valid, NOW };
