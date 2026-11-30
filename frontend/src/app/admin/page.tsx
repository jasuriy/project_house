import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AccountNav } from "@/components/account/account-nav";
import { AdminLists } from "@/components/admin/admin-lists";
import { SiteHeader } from "@/components/project/sections";
import { fetchAdminProjects, fetchAdminUsers, fetchCatalog, getAccount } from "@/lib/server-api";

// The admin page (design: docs/design/admin/admin.html). Nothing links to it: it is reached by typing
// /admin. It holds every email, so it reads the request and sits in a Suspense boundary, and it has
// no static title: the title is rendered only after the admin check below.
export default function AdminPage() {
  return (
    <div className="min-h-screen">
      <Suspense fallback={<SiteHeader />}>
        <Admin />
      </Suspense>
    </div>
  );
}

async function Admin() {
  const [users, projects, catalog, account] = await Promise.all([
    fetchAdminUsers(),
    fetchAdminProjects(),
    fetchCatalog(),
    getAccount(),
  ]);
  // Not the admin, or not logged in: the same 404 as any address that does not exist.
  if (!users || !projects) notFound();
  return (
    <>
      <title>Admin - Prostagram</title>
      <SiteHeader
        account={
          <Suspense fallback={null}>
            <AccountNav showAdd={false} />
          </Suspense>
        }
      />
      <main className="mx-auto max-w-[1920px] px-[16px] pb-[48px] pt-[16px] sm:px-[48px] sm:pt-[24px]">
        <h1 className="text-title font-bold tracking-[-0.02em]">Admin</h1>
        <p className="mt-[8px] text-body text-muted">Every account and project on Prostagram. Only you can open this page.</p>
        <AdminLists
          users={users}
          projects={projects}
          statuses={catalog.statuses}
          meId={account.state === "in" ? account.me.id : null}
        />
      </main>
    </>
  );
}
