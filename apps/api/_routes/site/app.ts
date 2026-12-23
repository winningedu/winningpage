// 사이트 공개 콘텐츠 영역 앱(홈, 푸터, 메뉴, 약관, 상품, 쿠폰 문구 읽기). 루트 앱(apps/api/_routes/app.ts)이 .route("/api/site", site) 로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. 대부분 로그인 없이 읽고, matched-tenant-ids 만 로그인한 사용자가 부른다.
// vercel.json 이 /api/site 아래 경로를 /api/app 진입 함수로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { publicFactory } from "#api/_lib/hono/factory.js";
import { banners } from "#api/_routes/site/banners.js";
import { companyNewsPreviews } from "#api/_routes/site/company-news-previews.js";
import { coupons } from "#api/_routes/site/coupons.js";
import { faqs } from "#api/_routes/site/faqs.js";
import { footerOperatorImages } from "#api/_routes/site/footer-operator-images.js";
import { homeMentors } from "#api/_routes/site/home-mentors.js";
import { homeSectionCopy } from "#api/_routes/site/home-section-copy.js";
import { homeSideBanners } from "#api/_routes/site/home-side-banners.js";
import { matchedTenantIds } from "#api/_routes/site/matched-tenant-ids.js";
import { noticePreviews } from "#api/_routes/site/notice-previews.js";
import { pageContent } from "#api/_routes/site/page-content.js";
import { pageContents } from "#api/_routes/site/page-contents.js";
import { popups } from "#api/_routes/site/popups.js";
import { premiumBookPages } from "#api/_routes/site/premium-book-pages.js";
import { products } from "#api/_routes/site/products.js";
import { programCategories } from "#api/_routes/site/program-categories.js";
import { terms } from "#api/_routes/site/terms.js";
import { universityAcceptances } from "#api/_routes/site/university-acceptances.js";

export const site = publicFactory
  .createApp()
  .route("/banners", banners)
  .route("/company-news-previews", companyNewsPreviews)
  .route("/coupons", coupons)
  .route("/faqs", faqs)
  .route("/footer-operator-images", footerOperatorImages)
  .route("/home-mentors", homeMentors)
  .route("/home-section-copy", homeSectionCopy)
  .route("/home-side-banners", homeSideBanners)
  .route("/matched-tenant-ids", matchedTenantIds)
  .route("/notice-previews", noticePreviews)
  .route("/page-content", pageContent)
  .route("/page-contents", pageContents)
  .route("/popups", popups)
  .route("/premium-book-pages", premiumBookPages)
  .route("/products", products)
  .route("/program-categories", programCategories)
  .route("/terms", terms)
  .route("/university-acceptances", universityAcceptances);
