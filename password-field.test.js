// Password fields: a show/hide control, no clear X, and text that survives leaving and coming back.
// Plus: password rules (12+ chars, lowercase, uppercase, special) and the live checklist.
const test = require("node:test");
const assert = require("node:assert/strict");
const { React, renderer, act, load } = require("./helpers.cjs");

const flatten = (style) => Object.assign({}, ...[].concat(style ?? []).flat(Infinity).filter(Boolean));

const theme = { colors: { fg: "#000", muted: "#777", danger: "#c00" }, font: {}, radius: {}, space: { md: 16 }, grad: { colors: [] }, createThemedStyles: (fn) => fn() };

function loadUi(os) {
  return load("src/components/ui.tsx", {
    react: React, "react/jsx-runtime": require("react/jsx-runtime"),
    "react-native": {
      AccessibilityInfo: { announceForAccessibility() {} }, ActivityIndicator: "Spinner", Platform: { OS: os },
      Pressable: "Pressable", Text: "Text", TextInput: "TextInput", View: "View",
      StyleSheet: { create: (styles) => styles, flatten },
    },
    "@expo/vector-icons": { Ionicons: "Icon" }, "expo-linear-gradient": { LinearGradient: "Gradient" },
    "@/theme": theme,
  });
}

const loadRules = () => load("src/lib/passwordRules.ts", {});

function loadChecklist() {
  return load("src/components/PasswordChecklist.tsx", {
    react: React, "react/jsx-runtime": require("react/jsx-runtime"),
    "react-native": { Text: "Text", View: "View" },
    "@/theme": theme,
    "@/lib/passwordRules": loadRules(),
  });
}

/** A controlled password field, as the sign-in and password screens use it. */
async function passwordField(os) {
  const { Field } = loadUi(os);
  let tree;
  function Host() {
    const [value, setValue] = React.useState("");
    return React.createElement(Field, { label: "Password", value, onChangeText: setValue, secure: true, autoComplete: "current-password" });
  }
  await act(async () => { tree = renderer.create(React.createElement(Host)); });
  const input = () => tree.root.findByType("TextInput");
  const type = async (next) => act(async () => input().props.onChangeText(next));
  const focus = async () => act(async () => input().props.onFocus({}));
  const blur = async () => act(async () => input().props.onBlur({}));
  return { tree, input, type, focus, blur };
}

/** A new-password form: the same Field plus the live checklist, like NewPasswordForm. */
async function newPasswordForm(os) {
  const { Field } = loadUi(os);
  const { PasswordChecklist } = loadChecklist();
  const { isPasswordValid } = loadRules();
  let tree;
  function Host() {
    const [value, setValue] = React.useState("");
    return React.createElement(
      React.Fragment, null,
      React.createElement(Field, { label: "Password", value, onChangeText: setValue, secure: true, autoComplete: "new-password" }),
      value.length > 0 ? React.createElement(PasswordChecklist, { value }) : null,
      React.createElement("Text", { testID: "status" }, isPasswordValid(value) ? "valid" : "invalid"),
    );
  }
  await act(async () => { tree = renderer.create(React.createElement(Host)); });
  const input = () => tree.root.findByType("TextInput");
  const type = async (next) => act(async () => input().props.onChangeText(next));
  const focus = async () => act(async () => input().props.onFocus({}));
  const blur = async () => act(async () => input().props.onBlur({}));
  const checklist = () => tree.root.findAllByType("View").find((n) => n.props.testID === "password-checklist");
  const items = () => (checklist() ? checklist().findAllByType("Text").map((n) => n.props.children) : []);
  const labels = () => (checklist() ? checklist().findAllByType("Text").map((n) => n.props.accessibilityLabel) : []);
  const status = () => tree.root.findAllByType("Text").find((n) => n.props.testID === "status").props.children;
  return { tree, input, type, focus, blur, checklist, items, labels, status };
}

// ---------------------------------------------------------------------------
// Existing field behaviour (unchanged)
// ---------------------------------------------------------------------------

for (const os of ["ios", "android"]) {
  test(`${os}: a password field hides its text by default and toggles it with a labelled 44px control, keeping autofill`, async () => {
    const field = await passwordField(os);
    assert.equal(field.input().props.secureTextEntry, true);
    assert.equal(field.input().props.autoComplete, "current-password");
    const toggle = () => field.tree.root.findAllByType("Pressable").find((node) => /password$/.test(node.props.accessibilityLabel ?? ""));
    assert.equal(toggle().props.accessibilityLabel, "Show password");
    assert.equal(flatten(toggle().props.style).width, 44);
    assert.equal(flatten(toggle().props.style).height, 44);
    await act(async () => toggle().props.onPress());
    assert.equal(field.input().props.secureTextEntry, false);
    assert.equal(toggle().props.accessibilityLabel, "Hide password");
    assert.equal(field.input().props.autoComplete, "current-password");
    await act(async () => toggle().props.onPress());
    assert.equal(field.input().props.secureTextEntry, true);
    await act(async () => field.tree.unmount());
  });

  test(`${os}: a focused password field has no clear button`, async () => {
    const field = await passwordField(os);
    await field.focus();
    await field.type("secret");
    assert.equal(field.tree.root.findAllByProps({ accessibilityLabel: "Clear text" }).length, 0);
    await act(async () => field.tree.unmount());
  });
}

test("ios: typing after leaving and returning continues the password instead of starting over", async () => {
  const field = await passwordField("ios");
  await field.focus();
  for (const next of ["s", "se", "sec", "secr"]) await field.type(next);
  await field.blur();
  await field.focus();
  // UIKit empties a secure field on the first keystroke of a new editing session and reports just that key.
  await field.type("e");
  assert.equal(field.input().props.value, "secre");
  await field.type("secret");
  assert.equal(field.input().props.value, "secret");
  // Backspace as the first key of a new session removes one character, not the whole password.
  await field.blur();
  await field.focus();
  await field.type("");
  assert.equal(field.input().props.value, "secre");
  // Autofill or paste after returning still replaces the field, as a password manager expects.
  await field.blur();
  await field.focus();
  await field.type("Generated#Password1");
  assert.equal(field.input().props.value, "Generated#Password1");
  await act(async () => field.tree.unmount());
});

test("android: refocusing never rewrites what the keyboard reports", async () => {
  const field = await passwordField("android");
  await field.focus();
  await field.type("secr");
  await field.blur();
  await field.focus();
  await field.type("secre");
  assert.equal(field.input().props.value, "secre");
  await act(async () => field.tree.unmount());
});

// ---------------------------------------------------------------------------
// Password rules (pure logic)
// ---------------------------------------------------------------------------

const failedRules = (password) => loadRules().validatePassword(password).results.filter((r) => !r.passed).map((r) => r.id);

test("rules: a password meeting every rule is valid", () => {
  const { validatePassword } = loadRules();
  const result = validatePassword("Secret#12345"); // exactly 12 characters
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.results.length, 4);
});

test("rules: each rule fails on its own", () => {
  assert.deepEqual(failedRules("SECRET#12345"), ["lowercase"]);
  assert.deepEqual(failedRules("secret#12345"), ["uppercase"]);
  assert.deepEqual(failedRules("Secret123456"), ["special"]);
  assert.deepEqual(failedRules("Se#1"), ["length"]);
});

test("rules: length boundary is exactly 12 characters", () => {
  const { validatePassword, PASSWORD_MIN_LENGTH } = loadRules();
  assert.equal(PASSWORD_MIN_LENGTH, 12);
  assert.equal(validatePassword("Secret#1234").valid, false); // 11
  assert.equal(validatePassword("Secret#12345").valid, true); // 12
  assert.equal(validatePassword("Secret#123456").valid, true); // 13
  assert.deepEqual(failedRules("Secret#1234"), ["length"]);
});

test("rules: very long passwords from a password manager are accepted", () => {
  const { validatePassword } = loadRules();
  assert.equal(validatePassword("Aa#" + "x".repeat(200)).valid, true);
});

test("rules: letters, digits and spaces are never special characters", () => {
  assert.deepEqual(failedRules("Secret 123456"), ["special"]); // space
  assert.deepEqual(failedRules("Secret1234567"), ["special"]); // digits
  assert.deepEqual(failedRules("Sécret1234567"), ["special"]); // accented letter
  assert.deepEqual(failedRules("abcdefghijkl"), ["uppercase", "special"]);
  assert.deepEqual(failedRules("ABCDEFGHIJKL"), ["lowercase", "special"]);
  assert.deepEqual(failedRules("123456789012"), ["lowercase", "uppercase", "special"]);
});

test("rules: every common special character is accepted, including underscore", () => {
  const { validatePassword } = loadRules();
  for (const ch of "!@#$%^&*()_+-=[]{};':\"\\|,.<>/?`~") {
    assert.equal(validatePassword("Secretsecret" + ch).valid, true, `expected "${ch}" to count as special`);
  }
});

test("rules: an empty or whitespace-only password fails every rule", () => {
  const { validatePassword } = loadRules();
  assert.equal(validatePassword("").results.every((r) => !r.passed), true);
  assert.equal(validatePassword("            ").valid, false); // 12 spaces
  assert.equal(validatePassword(undefined).valid, false);
});

test("rules: an emoji counts as one character, not two", () => {
  const { validatePassword } = loadRules();
  // "Aa#" + 8 emoji = 11 code points (22 UTF-16 units). Must fail the length rule.
  assert.equal(validatePassword("Aa#" + "😀".repeat(8)).valid, false);
  assert.equal(validatePassword("Aa#" + "😀".repeat(9)).valid, true);
});

// ---------------------------------------------------------------------------
// Checklist + field together
// ---------------------------------------------------------------------------

for (const os of ["ios", "android"]) {
  test(`${os}: the checklist shows four requirements and updates as the user types`, async () => {
    const form = await newPasswordForm(os);
    assert.equal(form.checklist(), undefined); // nothing shown before typing
    assert.equal(form.status(), "invalid");

    await form.focus();
    await form.type("a");
    assert.deepEqual(form.items(), [
      "○ At least 12 characters",
      "✓ One lowercase letter",
      "○ One uppercase letter",
      "○ One special character",
    ]);

    await form.type("aB");
    assert.equal(form.items()[2], "✓ One uppercase letter");

    await form.type("aB#");
    assert.equal(form.items()[3], "✓ One special character");
    assert.equal(form.items()[0], "○ At least 12 characters");
    assert.equal(form.status(), "invalid");

    await form.type("aB#aaaaaaaaa"); // 12 characters
    assert.deepEqual(form.items().map((t) => t[0]), ["✓", "✓", "✓", "✓"]);
    assert.equal(form.status(), "valid");

    await form.type("aB#aaaaaaaa"); // back to 11 characters
    assert.equal(form.items()[0], "○ At least 12 characters");
    assert.equal(form.status(), "invalid");
    await act(async () => form.tree.unmount());
  });

  test(`${os}: checklist items have accessibility labels that say met or not met`, async () => {
    const form = await newPasswordForm(os);
    await form.focus();
    await form.type("abc");
    assert.deepEqual(form.labels(), [
      "At least 12 characters: not met",
      "One lowercase letter: met",
      "One uppercase letter: not met",
      "One special character: not met",
    ]);
    await act(async () => form.tree.unmount());
  });

  test(`${os}: the form keeps the toggle, the 44px target, new-password autofill and no clear button`, async () => {
    const form = await newPasswordForm(os);
    assert.equal(form.input().props.secureTextEntry, true);
    assert.equal(form.input().props.autoComplete, "new-password");
    const toggle = () => form.tree.root.findAllByType("Pressable").find((n) => /password$/.test(n.props.accessibilityLabel ?? ""));
    assert.equal(toggle().props.accessibilityLabel, "Show password");
    assert.equal(flatten(toggle().props.style).width, 44);
    assert.equal(flatten(toggle().props.style).height, 44);
    await act(async () => toggle().props.onPress());
    assert.equal(form.input().props.secureTextEntry, false);
    assert.equal(toggle().props.accessibilityLabel, "Hide password");
    await form.focus();
    await form.type("Secret#12345");
    assert.equal(form.tree.root.findAllByProps({ accessibilityLabel: "Clear text" }).length, 0);
    await act(async () => form.tree.unmount());
  });

  test(`${os}: pasting or autofilling a strong password replaces the value and satisfies every rule`, async () => {
    const form = await newPasswordForm(os);
    await form.focus();
    await form.type("weak");
    assert.equal(form.status(), "invalid");
    await form.type("Generated#Password1");
    assert.equal(form.input().props.value, "Generated#Password1");
    assert.equal(form.status(), "valid");
    assert.deepEqual(form.items().map((t) => t[0]), ["✓", "✓", "✓", "✓"]);
    await act(async () => form.tree.unmount());
  });
}

test("ios: after leaving and returning, the checklist follows the continued password", async () => {
  const form = await newPasswordForm("ios");
  await form.focus();
  for (const next of ["S", "Se", "Sec", "Secr", "Secre", "Secret", "Secret#", "Secret#1", "Secret#12", "Secret#123", "Secret#1234"]) {
    await form.type(next);
  }
  assert.equal(form.status(), "invalid"); // 11 characters
  await form.blur();
  await form.focus();
  // UIKit reports only the new key; the field must continue the password, which reaches 12 characters.
  await form.type("5");
  assert.equal(form.input().props.value, "Secret#12345");
  assert.equal(form.status(), "valid");
  // Backspace first in a new session removes one character, so the password drops back to 11.
  await form.blur();
  await form.focus();
  await form.type("");
  assert.equal(form.input().props.value, "Secret#1234");
  assert.equal(form.status(), "invalid");
  assert.equal(form.items()[0], "○ At least 12 characters");
  // Autofill after returning replaces the whole value.
  await form.blur();
  await form.focus();
  await form.type("Generated#Password1");
  assert.equal(form.input().props.value, "Generated#Password1");
  assert.equal(form.status(), "valid");
  await act(async () => form.tree.unmount());
});

test("android: after leaving and returning, backspace and typing use exactly what the keyboard reports", async () => {
  const form = await newPasswordForm("android");
  await form.focus();
  await form.type("Secret#12345");
  assert.equal(form.status(), "valid");
  await form.blur();
  await form.focus();
  await form.type("Secret#1234"); // backspace
  assert.equal(form.input().props.value, "Secret#1234");
  assert.equal(form.status(), "invalid");
  await form.type("Secret#12345");
  assert.equal(form.input().props.value, "Secret#12345");
  assert.equal(form.status(), "valid");
  await act(async () => form.tree.unmount());
});
