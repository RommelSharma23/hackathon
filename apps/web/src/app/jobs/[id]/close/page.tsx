import { redirect } from 'next/navigation';

/** Close-out is now a part of the Release page. Old links and bookmarks land on that part. */
export default async function OldClose({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/jobs/${id}/release#close`);
}
