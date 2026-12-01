import CatalogBulkEditPanel from '../components/admin/CatalogBulkEditPanel';

/** Stand-alone admin route for bulk edits (/admin/bulk-edit). The same panel is the "Bulk Edit" tab in Admin. */
export default function CatalogBulkEditPage() {
  return (
    <div className="container" style={{ padding: '2rem 1rem 3rem', maxWidth: '1100px', margin: '0 auto' }}>
      <CatalogBulkEditPanel headingLevel={1} />
    </div>
  );
}
