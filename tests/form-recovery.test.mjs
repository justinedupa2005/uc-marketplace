import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const navigation = createRequire(import.meta.url)("next/navigation");

function compile(relative, overrides = {}, expose = "", env = process.env) {
  const filename = path.join(root, relative);
  const nativeRequire = createRequire(filename);
  const code = ts.transpileModule(readFileSync(filename, "utf8"), {
    fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", "process", code + expose)(
    (name) => Object.hasOwn(overrides, name) ? overrides[name] : name.startsWith("@/") || name.startsWith("./") ? {} : nativeRequire(name), mod, mod.exports, { env },
  );
  return mod.exports;
}

const forms = compile("src/lib/forms.ts");
const offline = () => new TypeError("Failed to fetch");
function redirectError() {
  try { navigation.redirect("/listing/created"); } catch (error) { return error; }
}

describe("forms after a refused or lost submission", () => {
  test("login waits for verification and cancels automatic continuation after edits", () => {
    const requested = { current: null };
    let checking = false;
    let resumed = 0;
    const { LoginForm } = compile("src/app/(public)/login/login-form.tsx", {
      "@/lib/forms": forms,
      "@/components/security-check": { SecurityCheck: "security-check" },
      react: {
        useState: () => [checking, (value) => { checking = value; }],
        useCallback: (callback) => callback,
        useRef: () => requested,
        useActionState: () => [{}, () => assert.fail("premature dispatch"), false],
      },
    }, "", { NEXT_PUBLIC_TURNSTILE_SITE_KEY: "configured" });
    const form = { isConnected: true, requestSubmit() { resumed++; } };
    for (const edited of [false, true]) {
      checking = false;
      const props = LoginForm({ nextPath: "/" }).props;
      const event = { currentTarget: form, preventDefault() { this.defaultPrevented = true; } };
      props.onSubmitCapture(event);
      assert.equal(event.defaultPrevented, true);
      props.onSubmit(event);
      if (edited) props.onInput();
      const check = LoginForm({ nextPath: "/" }).props.children.find(child => child?.type === "div" && child.props.children?.[1]?.type === "security-check");
      check.props.children[1].props.onVerified();
      check.props.children[1].props.onVerified();
      assert.equal(resumed, 1);
    }
  });

  test("submitting never lets the browser or React empty the form", (t) => {
    t.mock.method(globalThis, "FormData", function FakeFormData(form) { this.form = form; });
    const sent = [];
    const currentTarget = { id: "form" };
    let prevented = 0;
    forms.keepFormValues((data) => sent.push(data.form))({ currentTarget, preventDefault() { prevented++; } });
    assert.equal(prevented, 1);
    assert.deepEqual(sent, [currentTarget]);
    // SecurityCheck holds back a submission by cancelling its event first.
    forms.keepFormValues((data) => sent.push(data.form))({ currentTarget, defaultPrevented: true, preventDefault() { prevented++; } });
    assert.equal(sent.length, 1);
  });

  test("a lost connection becomes a message, while answers and redirects pass through", async () => {
    const fallback = (previous) => ({ previous, message: forms.CONNECTION_LOST_MESSAGE });
    assert.equal(await forms.withConnectionFallback(async () => "saved", fallback)("before", new FormData()), "saved");
    assert.deepEqual(await forms.withConnectionFallback(async () => { throw offline(); }, fallback)("before", new FormData()), { previous: "before", message: forms.CONNECTION_LOST_MESSAGE });
    const redirect = redirectError();
    await assert.rejects(forms.withConnectionFallback(async () => { throw redirect; }, fallback)("before", new FormData()), (error) => error === redirect);
  });

  test("every form that shows a server answer keeps its values and survives a lost connection", () => {
    const publicPages = "src/app/(public)";
    const app = "src/app/(marketplace)";
    for (const file of [
      `${publicPages}/login/login-form.tsx`, `${publicPages}/register/register-form.tsx`,
      `${publicPages}/register/resend-confirmation/resend-confirmation-form.tsx`,
      `${publicPages}/forgot-password/forgot-password-form.tsx`,
      `${publicPages}/reset-password/reset-password-form.tsx`, `${app}/verification/verification-form.tsx`,
      `${app}/verification/student-information.tsx`, `${app}/admin/verifications/[id]/review-actions.tsx`,
      `${app}/listing/[id]/edit/edit-form.tsx`, "src/features/profiles/components/edit-profile-form.tsx",
    ]) {
      const source = readFileSync(path.join(root, file), "utf8");
      assert.match(source, /onSubmit=\{keepFormValues\(/, file);
      assert.match(source, /withConnectionFallback(?:<\w+>)?\(/, file);
    }
    // A refused code is emptied on purpose; its email address is kept separately.
    for (const file of ["register/check-email/check-email-form.tsx", "forgot-password/enter-code/enter-code-form.tsx"]) {
      assert.match(readFileSync(path.join(root, publicPages, file), "utf8"), /withConnectionFallback\(/, file);
    }
    assert.match(readFileSync(path.join(root, "src/features/profiles/components/change-password-form.tsx"), "utf8"), /if \(event\.defaultPrevented\) return;/);
    assert.match(readFileSync(path.join(root, app, "sell/sell-form.tsx"), "utf8"), /onSubmit=\{keepFormValues\(/);
  });
});

const token = "33333333-3333-4333-8333-333333333333";
const owner = "11111111-1111-4111-8111-111111111111";

function sellFixture(steps = {}) {
  const calls = [];
  const next = (name, fallback) => {
    const step = steps[name]?.shift();
    if (step instanceof Error) throw step;
    return step ?? fallback;
  };
  const { publish } = compile("src/app/(marketplace)/sell/sell-form.tsx", {
    "./actions": {
      async cancelListingUpload(listingId, submissionId) { calls.push(["cancel", listingId, submissionId]); return next("cancel", true); },
      async prepareListingUpload(previous, data) {
        const listingId = `listing-${calls.filter(([name]) => name === "prepare").length + 1}`;
        calls.push(["prepare", data.get("submissionToken")]);
        return next("prepare", { submissionId: data.get("submissionToken"), message: null, fieldErrors: {}, upload: { listingId, ownerId: owner } });
      },
      async createListing(previous, data) { calls.push(["create", data.get("listingId"), data.get("submissionToken")]); return next("create", { submissionId: token, message: "refused", fieldErrors: {} }); },
    },
    "@/features/uploads/direct-upload": {
      validateDirectImages: async () => true,
      uploadPrivateImages: async () => next("upload", "uploaded"),
    },
    "@/features/uploads/private-images": { PRIVATE_IMAGE_EXTENSIONS: { "image/png": "png" } },
    "@/lib/abuse-limits": { UPLOAD_LIMIT_MESSAGE: "limited" },
    "@/lib/forms": forms,
  }, "\nmodule.exports.publish = publishWithDirectUploads;");
  const submit = (state) => {
    const data = new FormData();
    data.set("submissionToken", state.submissionId);
    data.append("images", new File(["x"], "item.png", { type: "image/png" }));
    return publish(state, data);
  };
  return { calls, submit };
}
const start = { submissionId: token, message: null, fieldErrors: {} };

describe("publishing over a bad connection", () => {
  test("losing the connection before a draft is known starts the retry with a new token", async () => {
    const { calls, submit } = sellFixture({ prepare: [offline()] });
    const lost = await submit(start);
    assert.match(lost.message, /lost the connection.*details are still here/);
    assert.notEqual(lost.submissionId, token);
    await submit(lost);
    assert.deepEqual(calls.at(-1), ["create", "listing-2", lost.submissionId]);
  });

  test("losing the connection during upload and cleanup lets the next try clean up and publish", async () => {
    const { calls, submit } = sellFixture({ upload: ["failed"], cancel: [offline()] });
    const lost = await submit(start);
    assert.match(lost.message, /was not published; please try again/);
    await submit(lost);
    assert.deepEqual(calls, [
      ["prepare", token], ["cancel", "listing-1", token],
      ["cancel", "listing-1", token], ["prepare", token], ["create", "listing-2", token],
    ]);
  });

  test("losing the answer to publishing keeps the token, so a published listing opens instead of being duplicated", async () => {
    const redirect = redirectError();
    const { calls, submit } = sellFixture({ create: [offline()], cancel: [false], prepare: [undefined, redirect] });
    const lost = await submit(start);
    assert.match(lost.message, /check whether the listing was already published/);
    assert.equal(lost.submissionId, token);
    await assert.rejects(submit(lost), (error) => error === redirect);
    assert.deepEqual(calls.slice(-2), [["cancel", "listing-1", token], ["prepare", token]]);
  });

  test("a second lost connection still remembers the unfinished draft", async () => {
    const { calls, submit } = sellFixture({ create: [offline()], cancel: [offline()] });
    const again = await submit(await submit(start));
    assert.equal(again.submissionId, token);
    await submit(again);
    assert.equal(calls.filter(([name, id]) => name === "cancel" && id === "listing-1").length, 2);
  });
});
