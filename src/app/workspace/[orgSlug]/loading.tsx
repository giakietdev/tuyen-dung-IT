export default function WorkspaceOrgLoading() {
  return (
    <div className="space-y-6" aria-busy="true" role="status">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-8 w-72 animate-pulse rounded-lg bg-[#E4E4E7]" />
          <div className="h-4 w-96 max-w-full animate-pulse rounded bg-[#E4E4E7]" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-10 w-32 animate-pulse rounded-lg bg-[#E4E4E7]" />
          <div className="h-10 w-32 animate-pulse rounded-lg bg-[#E4E4E7]" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-5"
          >
            <div className="h-4 w-28 animate-pulse rounded bg-[#E4E4E7]" />
            <div className="mt-3 h-8 w-20 animate-pulse rounded-lg bg-[#E4E4E7]" />
            <div className="mt-2 h-3.5 w-36 animate-pulse rounded bg-[#E4E4E7]" />
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 lg:col-span-8">
          <div className="mb-4 h-6 w-48 animate-pulse rounded bg-[#E4E4E7]" />
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-4 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-4"
              >
                <div className="space-y-2">
                  <div className="h-4 w-60 animate-pulse rounded bg-[#E4E4E7]" />
                  <div className="h-3.5 w-40 animate-pulse rounded bg-[#E4E4E7]" />
                </div>
                <div className="h-8 w-24 animate-pulse rounded-lg bg-[#E4E4E7]" />
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 lg:col-span-4">
          <div className="mb-4 h-6 w-36 animate-pulse rounded bg-[#E4E4E7]" />
          <div className="space-y-3">
            <div className="h-14 animate-pulse rounded-lg bg-[#E4E4E7]" />
            <div className="h-14 animate-pulse rounded-lg bg-[#E4E4E7]" />
            <div className="h-14 animate-pulse rounded-lg bg-[#E4E4E7]" />
          </div>
        </div>
      </div>
    </div>
  );
}
