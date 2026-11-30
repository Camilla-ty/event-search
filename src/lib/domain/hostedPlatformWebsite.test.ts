import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  classifyCompanyWebsiteTier,
  companyNeedsLogoReview,
  isCommunityPlatformWebsite,
  isHostedPlatformIdentityKey,
  isHostedPlatformWebsite,
  isSocialPlatformWebsite,
  normalizeCompanyIdentityFromWebsite,
  primaryWebsiteForIdentityPromotion,
  resolveCompanyWebsiteIdentity,
  selectCanonicalCompanyWebsite,
} from "./hostedPlatformWebsite";

describe("isHostedPlatformWebsite", () => {
  it("detects OpenSea collection URLs", () => {
    assert.equal(
      isHostedPlatformWebsite("https://opensea.io/collection/nekocore"),
      true,
    );
    assert.equal(
      isHostedPlatformWebsite("https://www.opensea.io/collection/nekocore/"),
      true,
    );
  });

  it("rejects bare OpenSea hostnames", () => {
    assert.equal(isHostedPlatformWebsite("https://opensea.io/"), false);
    assert.equal(isHostedPlatformWebsite("https://www.opensea.io"), false);
  });

  it("detects Magic Eden marketplace and collections URLs", () => {
    assert.equal(
      isHostedPlatformWebsite("https://magiceden.io/marketplace/nekocore"),
      true,
    );
    assert.equal(
      isHostedPlatformWebsite("https://www.magiceden.io/collections/cryptocats"),
      true,
    );
  });

  it("rejects bare Magic Eden hostnames", () => {
    assert.equal(isHostedPlatformWebsite("https://magiceden.io/"), false);
  });

  it("detects existing social platform URLs", () => {
    assert.equal(isHostedPlatformWebsite("https://www.youtube.com/@somechannel"), true);
    assert.equal(isHostedPlatformWebsite("https://x.com/somecompany"), true);
  });

  it("treats LinkedIn company pages as Tier 2 reference, not Tier 3 hosted", () => {
    assert.equal(
      isHostedPlatformWebsite("https://www.linkedin.com/company/atlantic-hpc/"),
      false,
    );
    assert.equal(isHostedPlatformWebsite("https://linktr.ee/somebrand"), false);
  });

  it("detects Mirror.xyz and GitHub Pages as Tier 3 hosted", () => {
    assert.equal(
      isHostedPlatformWebsite("https://mirror.xyz/eth/0xabc123"),
      true,
    );
    assert.equal(isHostedPlatformWebsite("https://acme.github.io"), true);
  });

  it("rejects corporate websites", () => {
    assert.equal(isHostedPlatformWebsite("https://www.acme.com/about"), false);
  });
});

describe("isSocialPlatformWebsite", () => {
  it("still detects social URLs only", () => {
    assert.equal(
      isSocialPlatformWebsite("https://www.linkedin.com/company/atlantic-hpc/"),
      true,
    );
    assert.equal(isSocialPlatformWebsite("https://x.com/somecompany"), true);
  });

  it("does not treat Tier 1 marketplace URLs as social", () => {
    assert.equal(
      isSocialPlatformWebsite("https://opensea.io/collection/nekocore"),
      false,
    );
    assert.equal(
      isSocialPlatformWebsite("https://magiceden.io/marketplace/nekocore"),
      false,
    );
  });
});

describe("normalizeCompanyIdentityFromWebsite", () => {
  it("preserves path for OpenSea collection URLs", () => {
    assert.equal(
      normalizeCompanyIdentityFromWebsite("https://opensea.io/collection/nekocore"),
      "opensea.io/collection/nekocore",
    );
  });

  it("keeps distinct identities for different OpenSea collections", () => {
    const nekocore = normalizeCompanyIdentityFromWebsite(
      "https://opensea.io/collection/nekocore",
    );
    const cryptocats = normalizeCompanyIdentityFromWebsite(
      "https://opensea.io/collection/cryptocats",
    );
    assert.notEqual(nekocore, cryptocats);
  });

  it("preserves path for Magic Eden marketplace URLs", () => {
    assert.equal(
      normalizeCompanyIdentityFromWebsite("https://magiceden.io/marketplace/nekocore"),
      "magiceden.io/marketplace/nekocore",
    );
    assert.equal(
      normalizeCompanyIdentityFromWebsite("https://magiceden.io/collections/cryptocats"),
      "magiceden.io/collections/cryptocats",
    );
  });

  it("preserves path for social URLs", () => {
    assert.equal(
      normalizeCompanyIdentityFromWebsite("https://www.linkedin.com/company/atlantic-hpc/"),
      "linkedin.com/company/atlantic-hpc",
    );
    assert.equal(
      normalizeCompanyIdentityFromWebsite("https://www.youtube.com/@somechannel"),
      "youtube.com/@somechannel",
    );
  });

  it("keeps distinct identities for different social pages", () => {
    const a = normalizeCompanyIdentityFromWebsite(
      "https://www.linkedin.com/company/atlantic-hpc/",
    );
    const b = normalizeCompanyIdentityFromWebsite(
      "https://www.linkedin.com/company/other-co/",
    );
    assert.notEqual(a, b);
  });

  it("uses hostname only for corporate websites", () => {
    assert.equal(normalizeCompanyIdentityFromWebsite("https://www.acme.com/about"), "acme.com");
  });

  it("collapses bare marketplace hosts to hostname only", () => {
    assert.equal(normalizeCompanyIdentityFromWebsite("https://opensea.io/"), "opensea.io");
    assert.equal(normalizeCompanyIdentityFromWebsite("https://magiceden.io"), "magiceden.io");
  });
});

describe("resolveCompanyWebsiteIdentity", () => {
  it("treats Discord invite/community URLs as no_identity", () => {
    assert.deepEqual(
      resolveCompanyWebsiteIdentity("https://discord.com/invite/qx2Vy5GCZ7"),
      { status: "no_identity" },
    );
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://discord.gg/qx2Vy5GCZ7"), {
      status: "no_identity",
    });
    assert.deepEqual(
      resolveCompanyWebsiteIdentity("https://discordapp.com/invite/abc"),
      { status: "no_identity" },
    );
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://discord.com"), {
      status: "no_identity",
    });
  });

  it("treats Instagram, TikTok, and GitHub profile URLs as no_identity", () => {
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://instagram.com/acme"), {
      status: "no_identity",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://www.instagram.com"), {
      status: "no_identity",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://tiktok.com/@acme"), {
      status: "no_identity",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://github.com/acme"), {
      status: "no_identity",
    });
  });

  it("treats multi-tenant directory / publishing / link-in-bio hosts as no_identity", () => {
    for (const url of [
      "https://gitlab.com/acme",
      "https://medium.com/@acme",
      "https://www.crunchbase.com/organization/acme",
      "https://wellfound.com/company/acme",
      "https://angel.co/company/acme",
      "https://beacons.ai/acme",
      "https://bio.site/acme",
      "https://link3.to/example",
      "https://link3.to",
      "https://www.reddit.com/r/acme",
      "https://substack.com/@acme",
      "https://coinmarketcap.com/currencies/example-token/",
      "https://www.coingecko.com/en/coins/example-token",
      "https://games.gg/sorare",
      "https://mirror.xyz",
    ]) {
      assert.deepEqual(
        resolveCompanyWebsiteIdentity(url),
        { status: "no_identity" },
        `expected no_identity for ${url}`,
      );
    }
  });

  it("allows bare platform-owner roots as domain identity keys", () => {
    for (const [url, domain] of [
      ["https://coingecko.com/", "coingecko.com"],
      ["https://www.coingecko.com", "coingecko.com"],
      ["https://coinmarketcap.com/", "coinmarketcap.com"],
      ["https://www.coinmarketcap.com/", "coinmarketcap.com"],
      ["coingecko.com", "coingecko.com"],
      ["coinmarketcap.com", "coinmarketcap.com"],
      ["https://github.com/", "github.com"],
      ["https://www.github.com", "github.com"],
      ["github.com", "github.com"],
      ["https://linkedin.com/", "linkedin.com"],
      ["https://www.linkedin.com/", "linkedin.com"],
      ["linkedin.com", "linkedin.com"],
      ["https://youtube.com/", "youtube.com"],
      ["https://www.youtube.com/", "youtube.com"],
      ["youtube.com", "youtube.com"],
    ] as const) {
      assert.deepEqual(
        resolveCompanyWebsiteIdentity(url),
        { status: "domain", domain },
        `expected domain identity for ${url}`,
      );
    }
  });

  it("keeps CoinGecko and CoinMarketCap listing paths as no_identity", () => {
    for (const url of [
      "https://www.coingecko.com/en/coins/bitcoin",
      "https://coingecko.com/coins/ethereum",
      "https://coinmarketcap.com/currencies/bitcoin/",
      "https://www.coinmarketcap.com/currencies/example-token",
      "https://coinmarketcap.com/abc",
    ]) {
      assert.deepEqual(
        resolveCompanyWebsiteIdentity(url),
        { status: "no_identity" },
        `expected no_identity for ${url}`,
      );
    }
  });

  it("admin save identity derivation preserves platform-owner bare domains", () => {
    // Mirrors updateCompanyAdmin / createCompany website → domain assignment.
    function domainFromWebsite(website: string): string | null {
      const identity = resolveCompanyWebsiteIdentity(website);
      if (identity.status === "unparseable") {
        throw new Error("Invalid company website");
      }
      return identity.status === "domain" ? identity.domain : null;
    }

    assert.equal(domainFromWebsite("https://www.coingecko.com/"), "coingecko.com");
    assert.equal(domainFromWebsite("https://coinmarketcap.com/"), "coinmarketcap.com");
    assert.equal(domainFromWebsite("https://github.com/"), "github.com");
    assert.equal(domainFromWebsite("https://www.linkedin.com/"), "linkedin.com");
    assert.equal(domainFromWebsite("https://www.youtube.com/"), "youtube.com");
    assert.equal(
      domainFromWebsite("https://coinmarketcap.com/currencies/bitcoin/"),
      null,
    );
    assert.equal(domainFromWebsite("https://www.coingecko.com/en/coins/bitcoin"), null);
    assert.equal(domainFromWebsite("https://github.com/acme"), null);
  });

  it("treats bare social hosts as no_identity but keeps path-aware handles", () => {
    for (const bare of ["https://x.com", "https://twitter.com/"]) {
      assert.deepEqual(
        resolveCompanyWebsiteIdentity(bare),
        { status: "no_identity" },
        `expected no_identity for bare ${bare}`,
      );
    }
    // Path-bearing handles keep their existing path-aware identity.
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://x.com/acme"), {
      status: "domain",
      domain: "x.com/acme",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://www.youtube.com/@acme"), {
      status: "domain",
      domain: "youtube.com/@acme",
    });
  });

  it("treats all Facebook host variants and paths with account-preserving identity", () => {
    const profileA =
      "https://www.facebook.com/profile.php?id=100068135449341&utm_source=test";
    const profileB =
      "https://www.facebook.com/profile.php?id=999999999999999";
    const vanity = "https://www.facebook.com/BrandName";
    const people = "https://www.facebook.com/people/beacontek/61578232785224";
    const fbDotCom = "https://fb.com/acme";
    const mobileProfile =
      "https://m.facebook.com/profile.php?id=100068135449341";
    const bare = "https://www.facebook.com";
    const profileNoId = "https://www.facebook.com/profile.php";

    assert.deepEqual(resolveCompanyWebsiteIdentity(profileA), {
      status: "domain",
      domain: "facebook.com/profile.php?id=100068135449341",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity(profileB), {
      status: "domain",
      domain: "facebook.com/profile.php?id=999999999999999",
    });
    assert.notEqual(
      normalizeCompanyIdentityFromWebsite(profileA),
      normalizeCompanyIdentityFromWebsite(profileB),
    );
    assert.notEqual(
      normalizeCompanyIdentityFromWebsite(profileA),
      "facebook.com/profile.php",
    );
    assert.notEqual(normalizeCompanyIdentityFromWebsite(profileA), "facebook.com");

    assert.deepEqual(resolveCompanyWebsiteIdentity(mobileProfile), {
      status: "domain",
      domain: "facebook.com/profile.php?id=100068135449341",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity(vanity), {
      status: "domain",
      domain: "facebook.com/brandname",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity(people), {
      status: "domain",
      domain: "facebook.com/people/beacontek/61578232785224",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity(fbDotCom), {
      status: "domain",
      domain: "facebook.com/acme",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity(bare), { status: "no_identity" });
    assert.deepEqual(resolveCompanyWebsiteIdentity(profileNoId), {
      status: "no_identity",
    });

    assert.equal(classifyCompanyWebsiteTier(profileA), 2);
    assert.equal(isHostedPlatformWebsite(profileA), false);
    assert.equal(isSocialPlatformWebsite(profileA), true);
  });

  it("primaryWebsiteForIdentityPromotion keeps a full URL when identity matches", () => {
    const full =
      "https://www.facebook.com/profile.php?id=100068135449341&utm_source=x";
    assert.equal(
      primaryWebsiteForIdentityPromotion(
        full,
        "facebook.com/profile.php?id=100068135449341",
      ),
      full,
    );
    assert.equal(
      primaryWebsiteForIdentityPromotion(null, "studentsforliberty.org"),
      "https://studentsforliberty.org",
    );
    assert.equal(
      primaryWebsiteForIdentityPromotion(
        "https://old.example",
        "studentsforliberty.org",
      ),
      "https://studentsforliberty.org",
    );
  });

  it("keeps publishing subdomains as distinct identities (not collapsed to the root)", () => {
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://acme.substack.com"), {
      status: "domain",
      domain: "acme.substack.com",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://acme.medium.com"), {
      status: "domain",
      domain: "acme.medium.com",
    });
  });

  it("preserves website while producing no domain for two different directory profiles", () => {
    // Two distinct companies on the same directory host must NOT collapse to a
    // shared bare-host identity key.
    const a = normalizeCompanyIdentityFromWebsite("https://www.crunchbase.com/organization/alpha");
    const b = normalizeCompanyIdentityFromWebsite("https://www.crunchbase.com/organization/beta");
    assert.equal(a, "");
    assert.equal(b, "");
  });


  it("does not use sites.google.com as a shared company identity", () => {
    const airis = "https://sites.google.com/view/airisaviolabsrl/";
    const rimba = "https://sites.google.com/ipgm.edu.my/rimba/";
    assert.deepEqual(resolveCompanyWebsiteIdentity(airis), { status: "no_identity" });
    assert.deepEqual(resolveCompanyWebsiteIdentity(rimba), { status: "no_identity" });
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://sites.google.com/"), {
      status: "no_identity",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://www.sites.google.com/view/airisaviolabsrl"), {
      status: "no_identity",
    });
    assert.equal(normalizeCompanyIdentityFromWebsite(airis), "");
    assert.equal(normalizeCompanyIdentityFromWebsite(rimba), "");
    assert.notEqual(normalizeCompanyIdentityFromWebsite(airis), "sites.google.com");
    assert.notEqual(normalizeCompanyIdentityFromWebsite(rimba), "sites.google.com");
  });

  it("treats link3.to profile URLs as no_identity without a shared domain key", () => {
    const foo = resolveCompanyWebsiteIdentity("https://link3.to/foo");
    const bar = resolveCompanyWebsiteIdentity("https://link3.to/bar");
    assert.deepEqual(foo, { status: "no_identity" });
    assert.deepEqual(bar, { status: "no_identity" });
    assert.equal(normalizeCompanyIdentityFromWebsite("https://link3.to/foo"), "");
    assert.equal(normalizeCompanyIdentityFromWebsite("https://link3.to/bar"), "");
    assert.notEqual(
      normalizeCompanyIdentityFromWebsite("https://link3.to/foo"),
      "link3.to",
    );
    assert.notEqual(
      normalizeCompanyIdentityFromWebsite("https://link3.to/bar"),
      "link3.to",
    );
  });

  it("rejects bare link3.to host as company identity", () => {
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://link3.to"), {
      status: "no_identity",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://www.link3.to/"), {
      status: "no_identity",
    });
    assert.equal(normalizeCompanyIdentityFromWebsite("https://link3.to"), "");
  });

  it("treats LinkedIn personal profiles as no_identity", () => {
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://www.linkedin.com/in/jane"), {
      status: "no_identity",
    });
  });

  it("keeps LinkedIn company pages as a path-aware identity", () => {
    assert.deepEqual(
      resolveCompanyWebsiteIdentity("https://www.linkedin.com/company/atlantic-hpc/"),
      { status: "domain", domain: "linkedin.com/company/atlantic-hpc" },
    );
  });

  it("applies B1 Telegram rules: handles keep identity, invites do not", () => {
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://t.me/acmecorp"), {
      status: "domain",
      domain: "t.me/acmecorp",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://telegram.me/acmecorp"), {
      status: "domain",
      domain: "telegram.me/acmecorp",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://t.me/+AbC123xyz"), {
      status: "no_identity",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://t.me/joinchat/AbC123"), {
      status: "no_identity",
    });
  });

  it("keeps corporate and existing hosted identities unchanged", () => {
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://www.acme.com/about"), {
      status: "domain",
      domain: "acme.com",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://x.com/somecompany"), {
      status: "domain",
      domain: "x.com/somecompany",
    });
    assert.deepEqual(
      resolveCompanyWebsiteIdentity("https://opensea.io/collection/nekocore"),
      { status: "domain", domain: "opensea.io/collection/nekocore" },
    );
  });

  it("resolves Mirror.xyz publication paths and GitHub Pages", () => {
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://mirror.xyz/eth/0xabc123"), {
      status: "domain",
      domain: "mirror.xyz/eth/0xabc123",
    });
    assert.deepEqual(resolveCompanyWebsiteIdentity("https://acme.github.io"), {
      status: "domain",
      domain: "acme.github.io",
    });
    assert.equal(
      normalizeCompanyIdentityFromWebsite("https://coinmarketcap.com/currencies/example-token/"),
      "",
    );
  });

  it("treats empty input as unparseable", () => {
    assert.deepEqual(resolveCompanyWebsiteIdentity(""), { status: "unparseable" });
    assert.deepEqual(resolveCompanyWebsiteIdentity("   "), { status: "unparseable" });
  });

  it("normalizeCompanyIdentityFromWebsite returns empty for community URLs", () => {
    assert.equal(
      normalizeCompanyIdentityFromWebsite("https://discord.com/invite/abc"),
      "",
    );
    assert.equal(normalizeCompanyIdentityFromWebsite("https://instagram.com/acme"), "");
    assert.equal(normalizeCompanyIdentityFromWebsite("https://www.acme.com/about"), "acme.com");
  });
});

describe("isCommunityPlatformWebsite", () => {
  it("matches the non-identity platforms", () => {
    assert.equal(isCommunityPlatformWebsite("https://discord.gg/abc"), true);
    assert.equal(isCommunityPlatformWebsite("https://instagram.com/acme"), true);
    assert.equal(isCommunityPlatformWebsite("https://github.com/acme"), true);
    assert.equal(isCommunityPlatformWebsite("https://gitlab.com/acme"), true);
    assert.equal(isCommunityPlatformWebsite("https://medium.com/@acme"), true);
    assert.equal(isCommunityPlatformWebsite("https://beacons.ai/acme"), true);
    assert.equal(isCommunityPlatformWebsite("https://link3.to/example"), true);
    assert.equal(isCommunityPlatformWebsite("https://www.crunchbase.com/organization/acme"), true);
    assert.equal(isCommunityPlatformWebsite("https://x.com"), true);
    assert.equal(isCommunityPlatformWebsite("https://www.linkedin.com/in/jane"), true);
    assert.equal(isCommunityPlatformWebsite("https://t.me/+invite"), true);
  });

  it("does not match corporate or path-aware hosted identities", () => {
    assert.equal(isCommunityPlatformWebsite("https://acme.com"), false);
    assert.equal(isCommunityPlatformWebsite("https://github.com/"), false);
    assert.equal(isCommunityPlatformWebsite("https://www.linkedin.com/"), false);
    assert.equal(isCommunityPlatformWebsite("https://www.youtube.com/"), false);
    assert.equal(
      isCommunityPlatformWebsite("https://www.linkedin.com/company/atlantic-hpc/"),
      false,
    );
    assert.equal(isCommunityPlatformWebsite("https://t.me/acmecorp"), false);
    assert.equal(isCommunityPlatformWebsite("https://opensea.io/collection/nekocore"), false);
  });
});

describe("isHostedPlatformIdentityKey", () => {
  it("detects stored OpenSea and Magic Eden collection identities", () => {
    assert.equal(isHostedPlatformIdentityKey("opensea.io/collection/nekocore"), true);
    assert.equal(isHostedPlatformIdentityKey("magiceden.io/marketplace/nekocore"), true);
    assert.equal(isHostedPlatformIdentityKey("magiceden.io/collections/cryptocats"), true);
  });

  it("detects stored social platform identities", () => {
    assert.equal(isHostedPlatformIdentityKey("linkedin.com/company/atlantic-hpc"), true);
    assert.equal(isHostedPlatformIdentityKey("x.com/somecompany"), true);
  });

  it("rejects hostname-only and corporate identities", () => {
    assert.equal(isHostedPlatformIdentityKey("opensea.io"), false);
    assert.equal(isHostedPlatformIdentityKey("acme.com"), false);
    assert.equal(isHostedPlatformIdentityKey("acme.com/about"), false);
  });
});

describe("companyNeedsLogoReview", () => {
  it("flags non-official websites without a manual logo", () => {
    assert.equal(
      companyNeedsLogoReview({
        website: "https://www.linkedin.com/company/atlantic-hpc/",
        logo_url: null,
        logo_source: "none",
      }),
      true,
    );
    assert.equal(
      companyNeedsLogoReview({
        website: "https://coinmarketcap.com/currencies/example-token/",
        logo_url: null,
        logo_source: "none",
      }),
      true,
    );
    assert.equal(
      companyNeedsLogoReview({
        website: "https://opensea.io/collection/nekocore",
        logo_url: null,
        logo_source: "none",
      }),
      true,
    );
    assert.equal(
      companyNeedsLogoReview({
        website: "https://magiceden.io/marketplace/nekocore",
        logo_url: null,
        logo_source: "storage",
      }),
      true,
    );
  });

  it("clears review once logo_source is manual", () => {
    assert.equal(
      companyNeedsLogoReview({
        website: "https://opensea.io/collection/nekocore",
        logo_url: "https://cdn.example/logo.png",
        logo_source: "manual",
      }),
      false,
    );
  });

  it("ignores corporate companies", () => {
    assert.equal(
      companyNeedsLogoReview({
        website: "https://acme.com",
        logo_url: null,
        logo_source: "none",
      }),
      false,
    );
  });
});

describe("classifyCompanyWebsiteTier", () => {
  it("classifies official, reference, and hosted URLs", () => {
    assert.equal(classifyCompanyWebsiteTier("https://sorare.com"), 1);
    assert.equal(classifyCompanyWebsiteTier("https://symbiogenesis.app"), 1);
    assert.equal(classifyCompanyWebsiteTier("https://github.com/"), 1);
    assert.equal(classifyCompanyWebsiteTier("https://www.linkedin.com/"), 1);
    assert.equal(classifyCompanyWebsiteTier("https://www.youtube.com/"), 1);
    assert.equal(
      classifyCompanyWebsiteTier("https://www.linkedin.com/company/acme-startup/"),
      2,
    );
    assert.equal(
      classifyCompanyWebsiteTier("https://coinmarketcap.com/currencies/example-token/"),
      2,
    );
    assert.equal(classifyCompanyWebsiteTier("https://games.gg/sorare"), 2);
    assert.equal(classifyCompanyWebsiteTier("https://mirror.xyz/eth/0xabc123"), 3);
    assert.equal(classifyCompanyWebsiteTier("https://acme.github.io"), 3);
    assert.equal(classifyCompanyWebsiteTier("https://x.com/sorare"), 3);
  });
});

describe("selectCanonicalCompanyWebsite", () => {
  it("prefers sorare.com over games.gg", () => {
    assert.equal(
      selectCanonicalCompanyWebsite([
        "https://games.gg/sorare",
        "https://www.sorare.com",
      ]),
      "https://www.sorare.com",
    );
  });

  it("prefers symbiogenesis.app over games.gg", () => {
    assert.equal(
      selectCanonicalCompanyWebsite([
        "https://games.gg/symbiogenesis",
        "https://symbiogenesis.app",
      ]),
      "https://symbiogenesis.app",
    );
  });

  it("accepts CoinMarketCap-only when it is the only candidate", () => {
    const cmc = "https://coinmarketcap.com/currencies/example-token/";
    assert.equal(selectCanonicalCompanyWebsite([cmc]), cmc);
  });

  it("accepts Mirror.xyz-only when it is the only candidate", () => {
    const mirror = "https://mirror.xyz/eth/0xabc123";
    assert.equal(selectCanonicalCompanyWebsite([mirror]), mirror);
  });

  it("always prefers higher-tier candidates over lower-tier fallbacks", () => {
    const official = "https://sorare.com";
    const directory = "https://games.gg/sorare";
    const mirror = "https://mirror.xyz/eth/0xabc123";
    const linkedin = "https://www.linkedin.com/company/sorare/";

    assert.equal(
      selectCanonicalCompanyWebsite([directory, linkedin, mirror, official]),
      official,
    );
    assert.equal(
      selectCanonicalCompanyWebsite([mirror, directory, linkedin]),
      linkedin,
    );
    assert.equal(selectCanonicalCompanyWebsite([mirror, directory]), directory);
  });
});
