"use client";

import Image from "next/image";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";

import { FormNotification } from "@/components/form-notification";
import { CONNECTION_LOST_MESSAGE, keepFormValues, withConnectionFallback } from "@/lib/forms";

import { prepareVerificationUpload, submitStudentVerification, type VerificationActionState } from "./actions";
import { isSupportedSchoolIdImage } from "./validation";
import { POLICY_VERSION } from "@/lib/auth/validation";
import { schoolIdRetentionNotice } from "@/features/verification/retention-notice";
import { uploadPrivateImages, validateDirectImages } from "@/features/uploads/direct-upload";
import { UPLOAD_LIMIT_MESSAGE } from "@/lib/abuse-limits";
import { PRIVATE_IMAGE_EXTENSIONS } from "@/features/uploads/private-images";

const initialState: VerificationActionState = { message: null };

async function verifyWithDirectUpload(previous: VerificationActionState, formData: FormData): Promise<VerificationActionState> {
  const file = formData.get("schoolId");
  formData.delete("schoolId");
  if (!(file instanceof File) || !(await validateDirectImages([file], 1))) {
    return { message: "Choose a valid JPEG, PNG, or WebP image no larger than 5 MB." };
  }
  const prepared = await prepareVerificationUpload(formData);
  if (!prepared.upload) return prepared;
  const { ownerId, verificationId } = prepared.upload;
  const path = `${ownerId}/${verificationId}/student-id.${PRIVATE_IMAGE_EXTENSIONS[file.type]}`;
  const uploaded = await uploadPrivateImages("student-verifications", [path], [file]);
  if (uploaded !== "uploaded") {
    return { message: uploaded === "limited" ? UPLOAD_LIMIT_MESSAGE : "We couldn't upload your school ID. Check your connection and retry." };
  }
  formData.set("verificationId", verificationId);
  formData.set("documentPath", path);
  return submitStudentVerification(previous, formData);
}

const verifyAction = withConnectionFallback(verifyWithDirectUpload, () => ({ message: CONNECTION_LOST_MESSAGE }));

export function VerificationForm() {
  const [state, formAction, pending] = useActionState(
    verifyAction,
    initialState,
  );
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [consented, setConsented] = useState(false);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function chooseFile(field: HTMLInputElement) {
    const file = field.files?.length === 1 ? field.files[0] : null;

    if (!file || !isSupportedSchoolIdImage(file)) {
      field.value = "";
      setSelectedFile(null);
      setPreviewUrl(null);
      setFileError("Choose a single JPEG, PNG, or WebP image no larger than 5 MB.");
      return;
    }

    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setFileError(null);
  }

  return (
    <form action={formAction} onSubmit={keepFormValues(formAction)} id="verification-form" aria-busy={pending} className="space-y-5">
      <section className="rounded-xl border border-[#c4c5d5] bg-white p-5 shadow-sm sm:p-7">
        <h2 className="text-xl font-bold">School ID</h2>
        <p className="mt-2 text-sm leading-6 text-[#444653]">
          Use a fictional sample ID for testing. Never upload a real school ID. JPEG, PNG, or WebP;
          maximum 5 MB.
        </p>

        <input
          id="school-id-image"
          type="file"
          name="schoolId"
          accept="image/jpeg,image/png,image/webp"
          required
          disabled={pending}
          ref={input}
          onChange={(event) => chooseFile(event.currentTarget)}
          aria-label="School ID image"
          aria-invalid={Boolean(fileError)}
          aria-describedby={fileError ? "school-id-error" : undefined}
          className="peer sr-only"
        />
        <label
          htmlFor="school-id-image"
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = pending ? "none" : "copy";
            setDragging(!pending);
          }}
          onDragLeave={(event) => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (pending || !input.current) return;
            input.current.files = event.dataTransfer.files;
            chooseFile(input.current);
          }}
          data-dragging={dragging}
          className="data-[dragging=true]:border-[#0038a8] data-[dragging=true]:bg-[#e6eeff] mt-5 flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-[#b7c5df] bg-[#f9faff] px-5 text-center transition hover:border-[#0038a8] hover:bg-[#e6eeff] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#0038a8]"
        >
          <Image src="/assets/app/upload-camera.svg" alt="" width={36} height={34} />
          <span className="mt-3 text-sm font-semibold text-[#002576]">
            {dragging ? "Drop image here" : selectedFile ? "Change image or drop a replacement" : "Choose image or drag and drop it here"}
          </span>
          <span className="mt-1 max-w-full truncate text-xs text-[#5b6070]">
            {selectedFile?.name ?? "No file selected"}
          </span>
        </label>
        {fileError && (
          <p id="school-id-error" role="alert" className="mt-3 text-sm text-[#ba1a1a]">
            {fileError}
          </p>
        )}

        {previewUrl && (
          <div className="mt-6">
            <h3 className="text-sm font-semibold">School ID preview</h3>
            <div className="relative mt-3 h-64 overflow-hidden rounded-lg border border-[#c4c5d5] bg-[#f2f3f8] sm:h-80">
              <Image
                src={previewUrl}
                alt="Preview of your selected school ID"
                fill
                sizes="(max-width: 640px) 100vw, 640px"
                unoptimized
                className="object-contain"
              />
            </div>
          </div>
        )}

        <div className="mt-6 rounded-lg bg-[#f2f5fc] p-4 text-sm text-[#444653]">
          <h3 className="font-semibold text-[#121c2a]">Before submitting</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 leading-6">
            <li>Make sure the entire school ID is visible.</li>
            <li>Your name and student ID number should be readable.</li>
            <li>Avoid blurry, dark, or cropped images.</li>
            <li>Use a made-up name and student number.</li>
          </ul>
        </div>
      </section>

      <section className="rounded-xl border border-[#c4c5d5] bg-white p-5 shadow-sm sm:p-7">
        <h2 className="text-xl font-bold">Privacy notice</h2>
        <input type="hidden" name="policyVersion" value={POLICY_VERSION} />
        <p className="mt-3 text-sm leading-6">
          Do not upload a real ID during testing. {schoolIdRetentionNotice().form}
          Read the <Link href="/policies#privacy" className="text-[#0038a8] underline">privacy policy</Link> for deletion requests.
        </p>
        <p className="mt-3 text-sm leading-6 text-[#444653]">
          Your school ID image is used to verify your student identity for this
          marketplace. It is stored in a private bucket and can be accessed by
          you and authorized administrators handling verification. It will not
          appear on your public marketplace profile or listings.
        </p>
        <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-lg border border-[#c4c5d5] p-4 text-sm leading-6">
          <input
            type="checkbox"
            name="privacyConsent"
            checked={consented}
            onChange={(event) => setConsented(event.target.checked)}
            disabled={pending}
            required
            className="mt-1 size-4 shrink-0 accent-[#0038a8]"
          />
          <span>
            I understand that my school ID will be stored privately and used
            for account verification. I consent to this use under the notice dated {POLICY_VERSION}.
          </span>
        </label>
      </section>

      {state.message && (
        <div aria-live="polite">
          <FormNotification variant="error">{state.message}</FormNotification>
        </div>
      )}

      <button
        type="submit"
        disabled={pending || !selectedFile || !consented}
        className="w-full rounded-lg bg-[#0038a8] px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-[#002576] disabled:cursor-not-allowed disabled:bg-[#7183ad] sm:w-auto"
      >
        {pending ? "Uploading ID and submitting..." : "Submit for verification"}
      </button>
    </form>
  );
}
