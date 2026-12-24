"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: "3rem", textAlign: "center" }}>
        <div role="alert" style={{ maxWidth: "32rem", margin: "0 auto" }}>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 600 }}>QuadOS encountered an error</h1>
          <p style={{ marginTop: "0.75rem", color: "#525252", fontSize: "0.875rem" }}>
            Please retry the request. If the issue persists, share the reference ID below with your
            administrator.
          </p>
          {error.digest ? (
            <p style={{ marginTop: "0.5rem", fontFamily: "monospace", fontSize: "0.75rem" }}>
              Reference ID: {error.digest}
            </p>
          ) : null}
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: "1.5rem",
              padding: "0.5rem 1rem",
              borderRadius: "0.375rem",
              border: "1px solid #171717",
              background: "#171717",
              color: "#ffffff",
              cursor: "pointer",
            }}
          >
            Try Again
          </button>
        </div>
      </body>
    </html>
  );
}
