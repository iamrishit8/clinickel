/**
 * Sets a clinic device up: trust the hub's certificate, then check that the device can keep,
 * install and use the camera in the app. Needs only the hub, never the internet.
 */
import { isLocale, localeInfo, locales } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, RadioGroup } from '@clinickel/ui';
import { useCallback, useEffect, useState } from 'react';
import { CameraCheck } from './CameraCheck.tsx';
import { CheckRow, type CheckResult } from './CheckRow.tsx';
import { useInstallOffer } from './install.ts';
import { isPlatform, platformOf, platforms, type Platform } from './platform.ts';

interface HubInfo {
  secureUrls: string[];
  fingerprint: string;
}

function useHubInfo() {
  const [info, setInfo] = useState<HubInfo | 'loading' | 'unavailable'>('loading');
  const load = useCallback(() => {
    setInfo('loading');
    fetch('/connect/info.json', { signal: AbortSignal.timeout(10_000) })
      .then(async (response) => {
        if (!response.ok) throw new Error('no certificate');
        setInfo((await response.json()) as HubInfo);
      })
      .catch(() => setInfo('unavailable'));
  }, []);
  useEffect(load, [load]);
  return { info, load };
}

/** Registration is the real proof of trust: browsers refuse it on a certificate they doubt. */
function useOfflineCheck(): CheckResult {
  const [result, setResult] = useState<CheckResult>('unchecked');
  useEffect(() => {
    // The development server has no offline copy to check.
    if (!import.meta.env.PROD || !window.isSecureContext) return;
    if (!('serviceWorker' in navigator)) return setResult('failed');
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then(
        () => setResult('passed'),
        () => setResult('failed'),
      );
  }, []);
  return result;
}

const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function Connect() {
  const { locale, t, setLocale } = useI18n();
  const words = t.connect;
  const secure = window.isSecureContext;
  const { info, load } = useHubInfo();
  const offline = useOfflineCheck();
  const install = useInstallOffer();
  const [platform, setPlatform] = useState<Platform>(() =>
    platformOf(navigator.userAgent, navigator.maxTouchPoints),
  );

  useEffect(() => {
    document.title = `${words.title} · Clinickel`;
  }, [words.title]);

  const section = 'flex flex-col items-start gap-3';
  const link = 'inline-flex min-h-control items-center underline';

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-6 p-4">
      <p className="text-heading">Clinickel</p>
      <h1 className="text-title">{words.title}</h1>
      {!secure && (
        <p>
          {words.untrusted} {words.insecureSignIn}
        </p>
      )}

      {secure && (
        <section aria-labelledby="checks" className="flex flex-col gap-3">
          <h2 id="checks" className="text-heading">
            {words.checks}
          </h2>
          <ul className="flex flex-col gap-3">
            <CheckRow label={words.secure} result="passed" />
            <CheckRow label={words.offline} result={offline} />
            <CheckRow label={words.installed} result={isInstalled() ? 'passed' : 'unchecked'} />
            <CameraCheck />
          </ul>
        </section>
      )}

      <RadioGroup
        legend={words.platform}
        options={platforms.map((value) => ({ value, label: words.platforms[value] }))}
        value={platform}
        onChange={(value) => {
          if (isPlatform(value)) setPlatform(value);
        }}
      />

      {secure && (
        <section aria-labelledby="install" className={section}>
          <h2 id="install" className="text-heading">
            {words.install}
          </h2>
          <p>{words.installSteps[platform]}</p>
          {install && (
            <Button variant="primary" onClick={install}>
              {words.installNow}
            </Button>
          )}
        </section>
      )}

      <section aria-labelledby="certificate" className={section}>
        <h2 id="certificate" className="text-heading">
          {words.certificate}
        </h2>
        {info === 'loading' && <p role="status">{words.loading}</p>}
        {info === 'unavailable' && (
          <>
            <p role="status">{words.noCertificate}</p>
            <Button onClick={load}>{words.retry}</Button>
          </>
        )}
        {typeof info === 'object' && (
          <>
            {/* No `download` attribute: it would stop an iPhone offering to install it. */}
            <a className={link} href="/connect/clinickel-ca.crt">
              {words.download}
            </a>
            <ol className="list-decimal pl-5">
              {words.trustSteps[platform].map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <h3 className="font-medium">{words.fingerprint}</h3>
            {/* Spaces, so a line never breaks inside a pair that someone is comparing. */}
            <p className="font-mono">{info.fingerprint.replaceAll(':', ' ')}</p>
            <p className="text-muted">{words.compare}</p>
            <h3 className="font-medium">{words.addresses}</h3>
            <ul>
              {info.secureUrls.map((url) => (
                <li key={url}>
                  <a className={`${link} break-all`} href={`${url}/#/connect`}>
                    {url}
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {secure && (
        <a className={link} href="#/">
          {words.back}
        </a>
      )}

      <RadioGroup
        legend={t.preferences.language}
        options={locales.map((value) => ({ value, label: localeInfo[value].name, lang: value }))}
        value={locale}
        onChange={(value) => {
          if (isLocale(value)) setLocale(value);
        }}
      />
    </main>
  );
}
