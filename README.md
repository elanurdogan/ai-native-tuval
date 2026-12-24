# 🧩 AI-Native Tuval

**Boş bir tuvalle başla. Ne istediğini yaz ya da söyle. Sayfa seninle birlikte şekillensin.**

YZM301 · Bonus Ödev, Kısım 2: AI-native tuval web sayfası.

| | |
|---|---|
| 🌐 **Canlı link** | https://elanurdogan.github.io/ai-native-tuval/ |
| 🎬 **Demo videosu** | _(YouTube linki yüklendikten sonra eklenecek)_ |
| 🧪 **Testler** | 52 birim/golden testi + 10 Playwright uçtan uca testi + canlı LLM golden testi **12/12** (aşağıda) |

![Dolu tuval](docs/screenshots/03-dolu-tuval.png)

## Nasıl çalışır?

1. **Giriş yap.** Kullanıcı adı ve şifreyle yerel oturum açılır. Her kullanıcı yalnızca kendi tuvalini görür.
2. **Boş tuval.** İlk girişte sayfada hiç kutu yoktur.
3. **Niyetini yaz ya da 🎤 ile söyle.** Örnekler: *"15 Ocak'taki final sınavıma geri sayım koy"*, *"Tokyo saatini göster"*, *"Alışveriş listesi: süt, ekmek"*.
4. **Model bir kutu önerir ve önizlemesini gösterir: "Saklayayım mı?"** Evet dersen kutu tuvale sabitlenir (📌). Hayır dersen kaybolur.
5. Kutuları **başlığından tutup sürükleyerek taşı**, kenarlarından **büyüt ya da küçült**.
6. **İyileştir:** *"geri sayıma ilerleme çubuğu ekle"*, *"hava durumu kutusunu büyüt"*. Model hangi kutuyu kastettiğini kendisi bulur ve değişikliği **önce/sonra** önizlemesiyle gösterir. Kutudaki ✨ düğmesi isteği o kutuya yönlendirir.
7. **Sil:** *"hava durumu kutusunu sil"* yazabilir ya da kutudaki 🗑️ düğmesine iki kez tıklayabilirsin.
8. **Kalıcılık:** Sayfayı yenilediğinde ya da çıkıp tekrar giriş yaptığında kutular aynı yerde ve aynı boyutta durur.

### Kutu kataloğu

| `type` | Ne yapar? | Alanlar |
|---|---|---|
| `note` | Not | `text` |
| `todo` | Yapılacaklar listesi (işaretlemeler de kalıcıdır) | `items[{text, done}]` |
| `countdown` | Canlı geri sayım, isteğe bağlı ilerleme çubuğu | `target`, `start`, `progress` |
| `link` | Bağlantı listesi (yalnızca http/https) | `links[{label, url}]` |
| `clock` | Saat dilimine göre canlı saat | `timezone` (IANA) |
| `weather` | Anlık hava durumu ([Open-Meteo](https://open-meteo.com), anahtarsız) | `city` |
| `chart` | Çubuk ya da çizgi grafik (SVG) | `chartType`, `data[{label, value}]` |

## Mimari

```mermaid
flowchart LR
  U[Kullanıcı<br/>yazı / 🎤 ses] --> C[Komut çubuğu]
  C -->|niyet + tuvaldeki kutular| L{Yorumlayıcı}
  L -->|temperature 0<br/>responseSchema| G[(Gemini / OpenRouter<br/>kullanıcının kendi anahtarı)]
  L -->|anahtarsız| R[Yerel mod<br/>kural tabanlı]
  G --> V[Şema doğrulayıcı<br/>validateEnvelope]
  R --> V
  V -->|geçersiz| E[Anlaşılır hata mesajı - Z9]
  V -->|create / update / delete| P[Önizleme<br/>Saklayayım mı?]
  P -->|Evet| B[Hazır bileşenler<br/>widgets.js]
  P -->|Hayır| X[Atılır]
  B --> T[gridstack.js tuval<br/>taşı / boyutlandır]
  T --> S[(localStorage<br/>kullanıcı başına)]
```

**"Decision, not generate":** LLM HTML ya da JavaScript **üretmez**. Yalnızca katalogdan bir kutu türü **seçer** ve alanlarını JSON olarak doldurur. Bu JSON önce Gemini'nin `responseSchema` kısıtıyla, sonra kendi doğrulayıcımız `src/schema.js` ile kontrol edilir. Ardından **benim yazdığım bileşenler** onu çizer. LLM çıktısı DOM'a hiçbir zaman `innerHTML` olarak girmez; metinler `textContent` ile yazılır ve `javascript:` gibi bağlantılar reddedilir. Bu, XSS'e karşı koruma sağlar.

Model her istekte tuvaldeki kutuları (id, tür, başlık, alanlar) da görür. Bu yüzden *"geri sayıma ilerleme çubuğu ekle"* dediğinde hangi kutuyu güncelleyeceğine (`action: "update", targetId`) kendisi karar verir.

| Dosya | Görev |
|---|---|
| `src/schema.js` | Katalog, `validateWidget`, `validateEnvelope` ve Gemini `responseSchema` |
| `src/llm.js` | Sistem istemi, Gemini/OpenRouter çağrısı, zaman aşımı, hata sınıflandırma |
| `src/localParser.js` | Anahtarsız "Yerel mod" (kural tabanlı yedek ve testlerde taban çizgisi) |
| `src/widgets.js` | Hazır bileşenler (DOM ve SVG) |
| `src/storage.js` | Yerel oturum (tuz + SHA-256) ve kullanıcı başına kalıcılık |
| `src/main.js` | Tuval (gridstack.js), önizleme ve onay akışı, ayarlar, sesli giriş |

### API anahtarı güvenliği

GitHub Pages statik bir sitedir, bu yüzden repoda **hiçbir anahtar yoktur**. Her kullanıcı kendi anahtarını ⚙️ **Ayarlar**'dan girer. Anahtar yalnızca o tarayıcının `localStorage`'ında, kullanıcı adına bağlı olarak saklanır ve doğrudan sağlayıcıya (Google ya da OpenRouter) gönderilir. "Anahtarı sil" düğmesi anahtarı kaldırır. `.env` dosyası `.gitignore`'dadır; yalnızca yerel canlı test için kullanılır.

Anahtarın yoksa **Yerel mod**'u seçebilirsin. Bu mod kural tabanlıdır, ücretsizdir ve LLM kadar esnek değildir. LLM bir hata verdiğinde hata bildirimindeki **"Yerel modla dene"** düğmesiyle de bu moda geçilebilir.

### Zorunlu özellikler: nerede karşılanıyor?

| # | Özellik | Karşılayan kısım | Test |
|---|---|---|---|
| Z1 | Giriş | `storage.js` (kullanıcı adı + şifre, tuzlu SHA-256), kullanıcı başına ayrı tuval | `Z1+Z2` e2e |
| Z2 | Boş tuval | İlk girişte 0 kutu (yalnızca ipucu metni gösterilir, ipucu bir kutu değildir) | `Z1+Z2`, `snapshot: boş tuval` |
| Z3 | Niyetten kutu | Yazılı istek ya da 🎤 Web Speech API (tr-TR) → LLM → kutu | `Z3+Z4` |
| Z4 | "Saklayayım mı?" | Önizleme penceresi: Evet → kaydet, Hayır → kaybolur | `Z3+Z4` |
| Z5 | Pin, taşı, boyutlandır | gridstack.js: başlıktan sürükle, köşelerden boyutlandır | `Z5+Z7` |
| Z6 | Düzenle, sil | `update` (önce/sonra önizlemesi) ve `delete` (komutla ya da 🗑️ ile) | `Z6` |
| Z7 | Kalıcılık | Konum, boyut ve içerik `localStorage`'da; yenileme ve tekrar girişte aynı kalır | `Z5+Z7` |
| Z8 | Canlı yayın | GitHub Pages (GitHub Actions: test → build → deploy) | canlı link |
| Z9 | Güvenli hata yönetimi | HTTP 4xx/5xx, 429, ağ hatası, 20 sn zaman aşımı, bozuk JSON, şema dışı kutu ve hatalı kutu çizimi kullanıcıya anlaşılır mesajla gösterilir; sayfa çökmez | `Z9` ×2, `llm.test.js` |

## Testler

```bash
npm test            # birim + golden (Yerel mod) testleri, anahtar gerekmez
npm run test:e2e    # Playwright: Z1–Z9 akışları + ekran görüntüsü (snapshot) testleri
npm run test:live   # canlı LLM golden testi (.env içinde GEMINI_API_KEY gerekir)
```

### Determinizm

- LLM çağrısında `temperature: 0`, `seed: 42`, sabit model (`gemini-3.5-flash-lite`), sabit sistem istemi, sabit `responseSchema` (alan sırası `propertyOrdering` ile sabit) ve `maxOutputTokens: 1024` kullanılır.
- Testlerde "şimdi" sabittir (`2026-12-24T12:00+03:00`). Böylece "15 Ocak" gibi göreli tarihler hep aynı sonuca çıkar.
- Uçtan uca testlerde Gemini ve Open-Meteo, Playwright `page.route` ile sahte yanıtlarla taklit edilir. Saat `page.clock` ile sabitlenir.

### Golden set: `tests/golden.json`

**10 niyet** ve her biri için beklenen kutu tanımı bulunur. Ayrıca bağlam gerektiren 2 vaka vardır: güncelleme ve silme.

| id | Niyet | Beklenen `type` |
|---|---|---|
| g01 | 15 Ocak saat 09:00'daki final sınavıma geri sayım koy | countdown |
| g02 | Bugünkü yapılacaklarım: rapor yaz, spora git, annemi ara | todo |
| g03 | İstanbul hava durumu | weather |
| g04 | Tokyo saatini göster | clock |
| g05 | Not al: Cuma günü proje toplantısı var | note |
| g06 | GitHub ve YouTube bağlantılarımı ekle: https://github.com, https://youtube.com | link |
| g07 | Haftalık çalışma saatlerim için grafik: Pzt 2, Sal 3, Çar 1, Per 4, Cum 2 | chart |
| g08 | Yılbaşına kaç gün kaldı | countdown |
| g09 | Alışveriş listesi: süt, ekmek, yumurta | todo |
| g10 | Ankara'da hava nasıl | weather |
| c01 | (tuvalde geri sayım varken) geri sayıma ilerleme çubuğu ekle | update |
| c02 | (tuvalde not + hava varken) hava durumu kutusunu sil | delete |

Her vaka için: (1) beklenen tanım şemadan geçer, (2) yorumlayıcının çıktısı şemadan geçer ve `type` alanı beklenenle aynıdır, (3) önemli alanlar da kontrol edilir (tarih, madde sayısı, saat dilimi vb.).

### Sonuçlar

| Test grubu | Komut | Sonuç |
|---|---|---|
| Şema doğrulama, LLM hata yönetimi (sahte fetch), golden (Yerel mod) | `npm test` | **52/52 geçti** |
| Uçtan uca: Z1–Z9 akışları + 2 snapshot testi | `npm run test:e2e` | **10/10 geçti** |
| **Canlı LLM golden** (`gemini-3.5-flash-lite`, her vaka 2 kez) | `npm run test:live` | **12/12 geçti**, `type` 12/12 doğru, **12/12 deterministik** (iki çalıştırmanın çıktısı birebir aynı) |

Canlı testin ayrıntılı çıktısı (her vakanın model yanıtı, süre ve token sayısı) [`docs/canli-test/golden-live.json`](docs/canli-test/golden-live.json) dosyasında. Test tarihi 24.12.2026; ortalama yanıt süresi **3,7 sn**.

#### Testlerin yakaladığı sorunlar ve yapılan düzeltmeler

Testler yalnızca "geçti" demek için değil, gerçek hataları bulmak için yazıldı. Bulunan sorunlar:

1. **`gemini-2.5-flash` yeni kullanıcılara kapatılmış.** İlk canlı çalıştırmada 12/12 vaka 404 döndü. Varsayılan model `gemini-3.5-flash-lite` yapıldı. 404 hata mesajı artık sağlayıcının kendi açıklamasını da gösteriyor.
2. **Model zorunlu alanları boş bırakıyordu.** Yeni modelle ilk çalıştırmada yalnızca **6/12** vaka geçti: `todo` kutusunda `items`, `link` kutusunda `links`, `chart` kutusunda `data` yoktu. Şema doğrulayıcı bunları doğru şekilde reddetti (Z9 çalıştı), ama kullanıcı açısından bu bir başarısızlıktı. Yapılan düzeltmeler:
   - Sistem istemine her kutu türü için **örnek** eklendi. Örnekler, ezber olmasın diye golden setteki isteklerden bilerek farklı seçildi.
   - **Kendini onarma:** Yanıt şemaya uymazsa, doğrulama hatası modele geri gönderilir ve **bir kez** düzeltme istenir. İkinci yanıt da geçersizse kullanıcıya anlaşılır bir hata gösterilir.
3. **Boş güncelleme:** *"geri sayıma ilerleme çubuğu ekle"* isteğinde model `update` döndürüyor ama kutuyu değiştirmiyordu (`progress:false`). Hiçbir şeyi değiştirmeyen güncelleme artık geçersiz sayılıyor ve düzeltme turunu tetikliyor.
4. **Sayı döngüsü:** Aynı istekte model bir kez `"w":3000000…` diye 4973 tokenlık bir döngüye girdi. `maxOutputTokens` sınırı ve sabit alan sırası (boyut alanları en sonda) eklenince sorun kayboldu.
5. **503 yoğunluk hataları:** Sağlayıcı yoğunken 503 dönüyor. Bu durumda uygulama 1,5 sn bekleyip **bir kez otomatik** tekrar deniyor.
6. **Liste maddesi bozulması (zayıf test kontrolünün yakalayamadığı hata):** Demo videosunda yapılacaklar listesinin ilk maddesi "rapor yaz spor git annemi ara" olarak çıktı. Golden test bunu kaçırmıştı, çünkü yalnızca madde **sayısına** bakıyordu. Test sıkılaştırıldı: artık madde metinleri, bağlantı URL'leri ve grafik değerleri de birebir karşılaştırılıyor. Nedeni, şemada liste öğelerinin alan sırasının sabit olmamasıydı; `propertyOrdering` eklenince düzeldi.
7. **Çıkış/giriş hatası:** Demo betiği, aynı sayfada çıkış yapıp tekrar giriş yapınca tuvalin bozulduğunu yakaladı. Hata düzeltildi ve bunun için ayrı bir regresyon testi eklendi.

Sonuç: canlı golden **6/12 → 12/12** (madde metinleri, URL'ler ve grafik değerleri dahil birebir içerik kontrolüyle).

### Snapshot testi

`e2e/tuval.spec.js` dosyasındaki iki test, sabit bir tuval durumunun ekran görüntüsünü Playwright `toHaveScreenshot` ile referans görüntüyle karşılaştırır: **boş tuval** ve **7 kutulu dolu tuval** (saat ve hava durumu sabitlenmiş hâlde). Referans görüntüler `e2e/tuval.spec.js-snapshots/` klasöründedir.

## Sorgu başına maliyet

Ölçüm, canlı golden testinin 24 çağrısının ortalamasıdır (`gemini-3.5-flash-lite`):

| | Token | Fiyat (standart katman, 1M token başına) | Sorgu başına |
|---|---|---|---|
| Girdi (sistem istemi + örnekler + tuvaldeki kutular + istek) | ~1.485 | $0.30 | $0.00045 |
| Çıktı (JSON kutu tanımı) | ~108 | $2.50 | $0.00027 |
| **Toplam** | | | **≈ $0.0007** (1 dolara yaklaşık 1.400 istek) |

- Gemini **ücretsiz katmanında maliyet $0**'dır. Ödevde bu katman kullanıldı.
- Kendini onarma turu gerekirse o istek yaklaşık iki kat maliyetlidir. Canlı testte bu tur hiç gerekmedi.
- Uygulama her istekten sonra komut çubuğunun altında modeli, süreyi, token sayısını ve tahmini maliyeti gösterir.
- Fiyat kaynağı: [ai.google.dev/gemini-api/docs/pricing](https://ai.google.dev/gemini-api/docs/pricing)

## Ekran görüntüleri

| Giriş | Boş tuval |
|---|---|
| ![Giriş](docs/screenshots/00-giris.png) | ![Boş tuval](docs/screenshots/01-bos-tuval.png) |
| **Önizleme: "Saklayayım mı?"** | **Dolu tuval (7 kutu)** |
| ![Önizleme](docs/screenshots/02-onizleme-saklayayim-mi.png) | ![Dolu tuval](docs/screenshots/03-dolu-tuval.png) |

## Kurulum

```bash
git clone https://github.com/elanurdogan/ai-native-tuval.git
cd ai-native-tuval
npm install
npm run dev          # http://localhost:5173/ai-native-tuval/
npx playwright install chromium   # e2e testleri için
```

Gemini anahtarını https://aistudio.google.com/apikey adresinden ücretsiz alabilirsin. Uygulamada ⚙️ Ayarlar → API anahtarı alanına gir.

## Kullanılan teknolojiler

- **Vite** ve düz JavaScript (ES modülleri; framework yok)
- **gridstack.js**: sürükle-bırak ve boyutlandırılabilir ızgara tuval
- **Google Gemini API** (`gemini-3.5-flash-lite`, yapılandırılmış JSON çıktısı) ya da **OpenRouter**
- **Open-Meteo**: anahtarsız hava durumu
- **Web Speech API**: Türkçe sesli giriş
- **Vitest**: birim, golden ve canlı LLM testleri. **Playwright**: uçtan uca ve snapshot testleri
- **GitHub Actions + GitHub Pages**: her push'ta test → build → yayın

## Sınırlamalar (dürüst notlar)

- Giriş, sunucusuz bir **yerel oturumdur**. Aynı tarayıcıyı paylaşan kullanıcıları birbirinden ayırır, ama farklı cihazlar arasında senkronizasyon yoktur. Gerçek bir kimlik sunucusu da değildir.
- Yerel mod kural tabanlıdır; serbest ifadelerde LLM kadar başarılı değildir.
- Sesli giriş Chrome ve Edge'de çalışır, Firefox'ta çalışmaz (düğme devre dışı kalır).
- Ekran görüntüsü referansları Windows/Chromium'da üretildi. Bu yüzden CI'da yalnızca birim ve golden testleri koşar; e2e testleri yerelde çalıştırılır.
