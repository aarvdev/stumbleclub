import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useApi, useSeo } from '../lib/hooks';
import { Page, PageHead } from '../components/Layout';

function Prose({ children }: { children: ReactNode }) {
  return <div className="max-w-3xl space-y-5 pt-8 text-base sm:text-lg leading-relaxed text-paper/85 [&_h2]:display [&_h2]:text-2xl sm:[&_h2]:text-3xl [&_h2]:text-paper [&_h2]:pt-6 [&_strong]:text-paper [&_a]:text-acid [&_li]:pl-2 [&_ul]:list-['—__'] [&_ul]:pl-6 [&_ul]:space-y-2">{children}</div>;
}

export function About() {
  useSeo('About', 'Stumble Club — One button. A random corner of the internet.');
  const { data } = useApi<{ discoveries: number; stumblesAllTime: number }>('/api/v1/stats/activity');
  return (
    <Page>
      <PageHead kicker="About" title={<>One button. <span className="text-acid">A random corner.</span></>} />
      <Prose>
        <p>Somewhere along the way the internet became five apps showing you more of what you already liked. Stumble Club is a small rebellion against that.</p>
        <p>Press <strong>Take me somewhere</strong> and you land on a random website in a new tab. Then press <strong>Next</strong>.</p>
        <h2>How it works</h2>
        <ul>
          <li>No login, no account, no email, no password.</li>
          <li>An automatic session remembers what you have seen so you don't get repeats until you have seen everything.</li>
          <li>Anyone can add a site. Automated checks verify it loads, read its title and description, and block spam, shorteners, and unsafe links.</li>
          <li>Sites that break or receive 3 reports are hidden automatically.</li>
        </ul>
        {data && (
          <p className="font-mono text-xs uppercase tracking-widest text-mute pt-4">
            {data.discoveries.toLocaleString()} live sites · {data.stumblesAllTime.toLocaleString()} stumbles taken
          </p>
        )}
        <p><Link to="/">Back to Stumble Club</Link></p>
      </Prose>
    </Page>
  );
}

export function Privacy() {
  useSeo('Privacy', 'What Stumble Club stores about anonymous visitors, and what it never stores.');
  return (
    <Page>
      <PageHead kicker="Plain-language privacy" title="Privacy" />
      <Prose>
        <h2>Anonymous session</h2>
        <p>On your first visit we silently create a random anonymous session in an HttpOnly cookie. We do not ask for an email, phone number, password, alias, or wallet.</p>
        <h2>What we store</h2>
        <ul>
          <li>Which sites your session has already been shown, so you don't see repeats until you've seen everything.</li>
          <li>Aggregate event counts (visits, stumbles, opens, submissions) without personal identifiers.</li>
        </ul>
        <h2>IP addresses</h2>
        <p>We never store your IP address. For rate limiting (such as max 5 site submissions per day) we compute a salted daily-rotating hash that expires automatically.</p>
        <p><Link to="/">Back to Stumble Club</Link></p>
      </Prose>
    </Page>
  );
}

export function Terms() {
  useSeo('Terms', 'Simple rules for using and adding sites to Stumble Club.');
  return (
    <Page>
      <PageHead kicker="Rules of the club" title="Terms" />
      <Prose>
        <p>Stumble Club links to third-party websites. We check links automatically for availability and safety, but we do not control external sites.</p>
        <h2>Submitting sites</h2>
        <ul>
          <li>Only submit public http/https websites you'd send to a curious friend.</li>
          <li>No adult content, gambling, betting, crypto airdrops/drainers, phishing, malware, piracy, or URL shorteners.</li>
          <li>Rate limited to 5 submissions per day.</li>
        </ul>
        <h2>Moderation</h2>
        <p>Sites that fail automated checks, stop loading, or receive 3 reports from different visitors are hidden automatically.</p>
        <p><Link to="/">Back to Stumble Club</Link></p>
      </Prose>
    </Page>
  );
}
