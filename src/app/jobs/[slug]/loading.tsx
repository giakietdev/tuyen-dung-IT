export default function JobDetailLoading() {
  return (
    <div className="min-h-dvh bg-[#FAFAFA]" aria-busy="true" role="status">
      <div className="h-16 border-b border-[#E4E4E7] bg-[#FFFFFF]">
        <div className="mx-auto flex h-full max-w-[1200px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="h-7 w-32 animate-pulse rounded-lg bg-[#E4E4E7]" />
          <div className="h-9 w-24 animate-pulse rounded-lg bg-[#E4E4E7]" />
        </div>
      </div>

      <main className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-5 flex items-center gap-2">
          <div className="h-3.5 w-16 animate-pulse rounded bg-[#E4E4E7]" />
          <div className="h-3.5 w-20 animate-pulse rounded bg-[#E4E4E7]" />
          <div className="h-3.5 w-40 animate-pulse rounded bg-[#E4E4E7]" />
        </div>

        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          <div className="flex flex-col gap-6 lg:col-span-8">
            <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6">
              <div className="flex items-start gap-4">
                <div className="h-16 w-16 shrink-0 animate-pulse rounded-xl bg-[#E4E4E7]" />
                <div className="min-w-0 flex-1 space-y-3">
                  <div className="h-8 w-4/5 animate-pulse rounded-lg bg-[#E4E4E7]" />
                  <div className="h-4 w-2/3 animate-pulse rounded bg-[#E4E4E7]" />
                </div>
              </div>
              <div className="mt-5 flex flex-wrap gap-2 border-t border-[#E4E4E7] pt-5">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-7 w-20 animate-pulse rounded-md bg-[#E4E4E7]"
                  />
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6">
              <div className="mb-4 h-6 w-48 animate-pulse rounded bg-[#E4E4E7]" />
              <div className="space-y-3">
                <div className="h-4 w-full animate-pulse rounded bg-[#E4E4E7]" />
                <div className="h-4 w-11/12 animate-pulse rounded bg-[#E4E4E7]" />
                <div className="h-4 w-10/12 animate-pulse rounded bg-[#E4E4E7]" />
                <div className="h-4 w-full animate-pulse rounded bg-[#E4E4E7]" />
                <div className="h-4 w-4/5 animate-pulse rounded bg-[#E4E4E7]" />
              </div>
            </div>
          </div>

          <aside className="flex flex-col gap-4 lg:col-span-4">
            <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6">
              <div className="space-y-4">
                <div className="h-4 w-24 animate-pulse rounded bg-[#E4E4E7]" />
                <div className="h-8 w-44 animate-pulse rounded-lg bg-[#E4E4E7]" />
                <div className="h-11 w-full animate-pulse rounded-lg bg-[#E4E4E7]" />
                <div className="h-10 w-full animate-pulse rounded-lg bg-[#E4E4E7]" />
              </div>
            </div>

            <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-5">
              <div className="space-y-3">
                <div className="h-5 w-32 animate-pulse rounded bg-[#E4E4E7]" />
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="h-16 animate-pulse rounded-lg bg-[#E4E4E7]" />
                  <div className="h-16 animate-pulse rounded-lg bg-[#E4E4E7]" />
                </div>
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
