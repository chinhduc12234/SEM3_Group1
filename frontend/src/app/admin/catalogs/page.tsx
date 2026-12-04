import CatalogScreen, { type CatalogKind } from "@/features/admin/catalogs/CatalogScreen";

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  const kind: CatalogKind = tab === "volunteer-groups" || tab === "budget-categories" ||
    tab === "measurement-units" || tab === "funding-types" ? tab : "causes";
  return <CatalogScreen key={kind} kind={kind} />;
}
