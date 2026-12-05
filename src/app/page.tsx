import { redirect } from 'next/navigation';

/** Entry point: authenticated users go to the dashboard; the auth layer (C3) redirects anonymous users to /login. */
export default function Home() {
  redirect('/dashboard');
}
