import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import FundCompare from "@/components/FundCompare";
import { getFunds } from "@/lib/data";
import { changeClass, compact, num, signedPct } from "@/lib/format";
import type { FundSummary } from "@/lib/types";

export const metadata: Metadata = {
  alternates: { canonical: "/fonlar/karsilastir" },
  title: "Fon Karşılaştırma: TEFAS Yatırım Fonu Getiri Karşılaştırma Tablosu",
  description:
    "Yatırım fonlarını karşılaştır: hisse senedi, fon sepeti, para piyasası, altın ve katılım fonlarının 1 ay, yılbaşından beri ve 1 yıllık getirileri, büyüklük ve yatırımcı sayısı tek tabloda.",
};

// Google'ın da okuyabildiği hazır tablolar: her fon türünde 1 yıllık getirisi en yüksek fonlar.
// Serbest fonlar yalnızca nitelikli yatırımcıya açık olduğu için listeye alınmadı.
const GROUPS: { umbrella: string; title: string; slug: string; about: string }[] = [
  { umbrella: "Hisse Senedi Şemsiye Fonu", title: "Hisse senedi fonları", slug: "hisse", about: "Portföyünün en az %80'i hisse senedinden oluşan fonlar. Getirisi borsayla birlikte dalgalanır." },
  { umbrella: "Fon Sepeti Şemsiye Fonu", title: "Fon sepeti fonları", slug: "fon-sepeti", about: "Başka yatırım fonlarına ve borsa yatırım fonlarına yatırım yapan fonlar; tek fonda birden çok fonun dağılımını sunar." },
  { umbrella: "Para Piyasası Şemsiye Fonu", title: "Para piyasası fonları", slug: "para-piyasasi", about: "Kısa vadeli, düşük riskli araçlara (repo, mevduat, kısa vadeli borçlanma) yatırım yapan fonlar." },
  { umbrella: "Kıymetli Madenler Şemsiye Fonu", title: "Altın ve kıymetli maden fonları", slug: "altin", about: "Altın, gümüş gibi kıymetli madenlere ve bunlara dayalı araçlara yatırım yapan fonlar." },
  { umbrella: "Borçlanma Araçları Şemsiye Fonu", title: "Borçlanma araçları fonları", slug: "borclanma", about: "Devlet tahvili, hazine bonosu ve özel sektör borçlanma araçlarına yatırım yapan fonlar." },
  { umbrella: "Katılım Şemsiye Fonu", title: "Katılım fonları", slug: "katilim", about: "Faizsiz finans ilkelerine uygun araçlara (kira sertifikası, katılım hesabı, uygun hisseler) yatırım yapan fonlar." },
  { umbrella: "Değişken Şemsiye Fonu", title: "Değişken fonlar", slug: "degisken", about: "Varlık dağılımını piyasa koşullarına göre serbestçe değiştirebilen fonlar." },
];

/** Çok küçük fonlar tabloyu yanıltmasın: en az 50 milyon ₺ büyüklük */
const MIN_SIZE = 50_000_000;
const TOP = 10;

function topFunds(funds: FundSummary[], umbrella: string) {
  return funds
    .filter((f) => f.umbrella === umbrella && f.r1y != null && (f.size ?? 0) >= MIN_SIZE)
    .sort((a, b) => (b.r1y ?? 0) - (a.r1y ?? 0))
    .slice(0, TOP);
}

function shortName(name: string) {
  return name.replace(/\s+(ŞEMSİYE\s+)?FONU?$/i, "").replace(/\s+PORTFÖY\s+YÖNETİMİ\s+A\.Ş\.?/i, " PORTFÖY");
}

export default function FundComparePage() {
  const all = getFunds().funds;
  // Küçük grafik verisi bu sayfada gerekmiyor; sayfa hafif kalsın
  const funds = all.map((f) => ({ ...f, spark: undefined }));
  const groups = GROUPS.map((g) => ({ ...g, rows: topFunds(all, g.umbrella) })).filter((g) => g.rows.length > 0);
  const priceDate = all.reduce<string | null>((m, f) => (f.priceDate && (!m || f.priceDate > m) ? f.priceDate : m), null);

  return (
    <div className="space-y-4">
      <div className="text-sm text-muted">
        <Link href="/fonlar" className="hover:text-text">
          Yatırım Fonları
        </Link>{" "}
        / Karşılaştır
      </div>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Fon Karşılaştırma</h1>
        <p className="mt-1 text-sm text-muted">
          En fazla 5 fon seç; getirileri aynı başlangıca (100) endekslenmiş grafikte ve tabloda yan yana gör. Bağlantıyı
          paylaşırsan karşılaştırma aynı şekilde açılır. Aşağıda her fon türü için hazır karşılaştırma tabloları var.
        </p>
      </div>
      <Suspense>
        <FundCompare funds={funds} />
      </Suspense>

      <section className="space-y-4 pt-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Fon türlerine göre karşılaştırma tablosu</h2>
          <p className="mt-1 text-sm text-muted">
            Her türde son 1 yılda en çok getiri sağlayan {TOP} fon (portföy büyüklüğü 50 milyon ₺ üzeri). Veriler TEFAS
            kaynaklıdır{priceDate ? `, ${priceDate.split("-").reverse().join(".")} tarihli fiyatlarla hesaplanmıştır` : ""}.
            Geçmiş getiri gelecekteki getirinin göstergesi değildir; yatırım tavsiyesi değildir.
          </p>
          <nav className="mt-2 flex flex-wrap gap-2 text-sm">
            {groups.map((g) => (
              <a key={g.slug} href={`#${g.slug}`} className="rounded-full border border-border px-3 py-1 hover:text-text">
                {g.title}
              </a>
            ))}
          </nav>
        </div>

        {groups.map((g) => (
          <div key={g.slug} id={g.slug} className="card scroll-mt-20 space-y-2 p-3 sm:p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-lg font-semibold">{g.title} karşılaştırma</h3>
              <Link
                href={`/fonlar/karsilastir?kod=${g.rows.slice(0, 5).map((f) => f.code).join(",")}`}
                className="text-sm text-accent hover:underline"
              >
                {"İlk 5'i grafikte karşılaştır →"}
              </Link>
            </div>
            <p className="text-sm text-muted">{g.about}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular">
                <thead className="border-b border-border text-xs text-muted">
                  <tr>
                    <th className="px-2 py-2 text-left font-medium">Fon</th>
                    <th className="px-2 py-2 text-right font-medium">1 Ay</th>
                    <th className="px-2 py-2 text-right font-medium">Yılbaşından</th>
                    <th className="px-2 py-2 text-right font-medium">1 Yıl</th>
                    <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Büyüklük</th>
                    <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Yatırımcı</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((f) => (
                    <tr key={f.code} className="border-b border-border/50 last:border-0">
                      <td className="px-2 py-2">
                        <Link href={`/fonlar/${f.code}`} className="font-semibold hover:underline">
                          {f.code}
                        </Link>
                        <div className="max-w-48 truncate text-xs text-muted sm:max-w-md" title={f.name}>
                          {shortName(f.name)}
                        </div>
                      </td>
                      <td className={`px-2 py-2 text-right ${changeClass(f.r1m)}`}>{signedPct(f.r1m)}</td>
                      <td className={`px-2 py-2 text-right ${changeClass(f.rytd)}`}>{signedPct(f.rytd)}</td>
                      <td className={`px-2 py-2 text-right font-medium ${changeClass(f.r1y)}`}>{signedPct(f.r1y)}</td>
                      <td className="hidden px-2 py-2 text-right sm:table-cell">{compact(f.size)} ₺</td>
                      <td className="hidden px-2 py-2 text-right sm:table-cell">{num(f.investors, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </section>

      <section className="card space-y-3 p-3 text-sm sm:p-4">
        <h2 className="text-lg font-semibold">Yatırım fonları nasıl karşılaştırılır?</h2>
        <p>
          <strong>Aynı türdeki fonları karşılaştır.</strong> Hisse senedi fonunu para piyasası fonuyla kıyaslamak yanıltır;
          riskleri ve amaçları farklıdır. Yukarıdaki tablolar bu yüzden fon türüne göre ayrılmıştır.
        </p>
        <p>
          <strong>Tek bir döneme bakma.</strong> 1 aylık getiri şansa bağlı olabilir; 1 yıl, 3 yıl ve yılbaşından beri
          getirileri birlikte değerlendir. Grafikte fonların aynı başlangıçtan (100) nasıl ayrıştığını görebilirsin.
        </p>
        <p>
          <strong>Büyüklük ve yatırımcı sayısına bak.</strong> Çok küçük fonlarda birkaç büyük alım satım getiriyi
          sıçratabilir. Risk değeri (1–7) fonun ne kadar dalgalı olduğunu gösterir.
        </p>
        <p>
          <strong>Enflasyonla kıyasla.</strong> Getirinin enflasyonun üzerinde olup olmadığı, paranın gerçekten değer
          kazanıp kazanmadığını gösterir. Tüm fonları sıralamak ve filtrelemek için{" "}
          <Link href="/fonlar" className="text-accent hover:underline">
            yatırım fonları listesine
          </Link>{" "}
          bak.
        </p>
      </section>
    </div>
  );
}
