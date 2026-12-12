// The wordmark: "plimsol" set in Archivo SemiBold as outlines, "sol" in Solana's colours, and the
// o replaced by a Plimsoll mark: a ring with the load line through it. The line is the loan's
// liquidation line; the product keeps loans above it.
import { useId } from 'react';

const VIEWBOX = '-20 -860 3706 1028';
const PLIM = 'M65 173V-526H166L176 -456H183Q209 -497 251.0 -517.5Q293 -538 344 -538Q409 -538 455.5 -509.0Q502 -480 527.5 -419.0Q553 -358 553 -262Q553 -168 527.0 -107.0Q501 -46 455.5 -17.0Q410 12 351 12Q315 12 285.0 4.0Q255 -4 232.0 -20.5Q209 -37 193 -61H187V173ZM306 -93Q351 -93 377.5 -110.5Q404 -128 415.5 -164.0Q427 -200 427 -255V-269Q427 -325 415.5 -361.5Q404 -398 377.5 -415.5Q351 -433 306 -433Q265 -433 238.5 -414.0Q212 -395 199.5 -358.5Q187 -322 187 -269V-257Q187 -218 194.0 -187.5Q201 -157 215.5 -136.0Q230 -115 252.5 -104.0Q275 -93 306 -93Z M657 0V-723H779V0Z M909 -607V-723H1031V-607ZM909 0V-526H1031V0Z M1161 0V-526H1263L1273 -456H1280Q1297 -480 1319.0 -498.5Q1341 -517 1369.5 -527.5Q1398 -538 1432 -538Q1478 -538 1514.0 -519.0Q1550 -500 1570 -456H1577Q1594 -480 1617.0 -498.5Q1640 -517 1670.0 -527.5Q1700 -538 1735 -538Q1782 -538 1818.0 -521.0Q1854 -504 1875.0 -465.0Q1896 -426 1896 -361V0H1774V-336Q1774 -363 1768.0 -381.5Q1762 -400 1751.5 -410.5Q1741 -421 1725.5 -426.0Q1710 -431 1692 -431Q1663 -431 1640.0 -415.0Q1617 -399 1603.5 -371.0Q1590 -343 1590 -306V0H1468V-336Q1468 -363 1462.0 -381.5Q1456 -400 1445.5 -410.5Q1435 -421 1419.5 -426.0Q1404 -431 1386 -431Q1357 -431 1333.5 -415.0Q1310 -399 1296.5 -371.0Q1283 -343 1283 -306V0Z';
const SOL = 'M2227 12Q2170 12 2127.0 -0.5Q2084 -13 2055.0 -35.0Q2026 -57 2011.5 -86.5Q1997 -116 1997 -151Q1997 -156 1997.5 -160.0Q1998 -164 1998 -166H2118V-158Q2119 -131 2135.0 -114.5Q2151 -98 2177.0 -91.0Q2203 -84 2232 -84Q2258 -84 2281.5 -89.5Q2305 -95 2320.5 -107.5Q2336 -120 2336 -140Q2336 -166 2316.0 -180.0Q2296 -194 2263.5 -203.0Q2231 -212 2194 -222Q2161 -231 2128.0 -242.0Q2095 -253 2068.5 -270.0Q2042 -287 2025.5 -314.0Q2009 -341 2009 -381Q2009 -420 2026.0 -449.0Q2043 -478 2073.0 -497.5Q2103 -517 2144.0 -527.0Q2185 -537 2233 -537Q2280 -537 2318.5 -527.0Q2357 -517 2385.5 -498.5Q2414 -480 2429.5 -453.5Q2445 -427 2445 -395Q2445 -388 2444.5 -381.0Q2444 -374 2444 -373H2325V-380Q2325 -399 2313.5 -412.5Q2302 -426 2280.5 -434.0Q2259 -442 2227 -442Q2203 -442 2185.0 -438.0Q2167 -434 2155.5 -427.0Q2144 -420 2138.0 -411.0Q2132 -402 2132 -391Q2132 -372 2147.0 -361.0Q2162 -350 2187.5 -342.0Q2213 -334 2243 -325Q2279 -315 2317.0 -304.5Q2355 -294 2387.5 -278.0Q2420 -262 2440.0 -233.0Q2460 -204 2460 -156Q2460 -110 2442.5 -77.5Q2425 -45 2393.5 -25.5Q2362 -6 2319.5 3.0Q2277 12 2227 12Z M3478.5 0V-723H3600.5V0Z';

export function Logo({ height = 30, inverse = false }: { height?: number; inverse?: boolean }) {
  const id = useId().replace(/:/g, '');
  const ink = inverse ? '#ffffff' : 'var(--ink)';
  return (
    <svg className="logo" viewBox={VIEWBOX} height={height} role="img" aria-label="plimsol">
      <defs>
        <linearGradient id={`sol${id}`} gradientUnits="userSpaceOnUse" x1="1957" y1="0" x2="3666" y2="0">
          <stop offset="0" stopColor="#9945ff" />
          <stop offset="1" stopColor={inverse ? '#14f195' : '#0fd68e'} />
        </linearGradient>
      </defs>
      <path d={PLIM} fill={ink} />
      <path d={SOL} fill={`url(#sol${id})`} />
      <circle cx="2955.8" cy="-263.0" r="218.9" fill="none" stroke={`url(#sol${id})`} strokeWidth="112.2" />
      <rect x="2557.0" y="-285.0" width="797.5" height="43.9" fill={ink} />
    </svg>
  );
}

/** The mark alone: the ring and its line. */
export function Mark({ size = 20, level }: { size?: number; level?: string }) {
  return (
    <svg className={`mark ${level ?? ''}`} viewBox="0 0 100 100" width={size} height={size} aria-hidden>
      <circle cx="50" cy="50" r="24" fill="none" stroke="currentColor" strokeWidth="10" />
      <rect x="12" y="46.5" width="76" height="7" fill="var(--ink)" />
    </svg>
  );
}
