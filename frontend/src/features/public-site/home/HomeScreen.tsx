"use client";

import homeStyles from "@/features/public-site/home/Home.module.css";
import Link from "next/link";
import HeroSlideshow from "@/features/public-site/home/HeroSlideshow";
import JoinButton from "@/features/public-site/participation/JoinButton";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";

import homeContent from "../../../../public/giveaid-home.json";

const { causes, stories, moments } = homeContent;

export default function HomeScreen() {
  return (
    <LocalizedTree>
      <div className="ga-site">
        <main>
          <HeroSlideshow />
          <aside className="ga-org-invite">
            <div className="ga-container">
              <p>
                <strong>Bạn đại diện cho một tổ chức vì cộng đồng?</strong>Đăng ký hồ sơ, gửi giấy
                tờ pháp lý và theo dõi kết quả xét duyệt trên Give-AID.
              </p>
              <Link className="ga-text-link" href="/organizations/new">
                Đăng ký tổ chức <span>↗</span>
              </Link>
            </div>
          </aside>
          <section className={`ga-section ${homeStyles.causes}`}>
            <div className="ga-container">
              <div className="ga-section-heading">
                <div>
                  <p className="ga-kicker">01 / ĐIỀU BẠN QUAN TÂM</p>
                  <h2>
                    Chung tay vì điều
                    <br />
                    <em>bạn tin tưởng.</em>
                  </h2>
                </div>
                <p>
                  Mỗi câu chuyện đều xứng đáng được lắng nghe. Hãy tìm một lĩnh vực gần gũi với bạn.
                </p>
              </div>
              <div className={homeStyles.causeList}>
                {causes.map((cause, i) => (
                  <Link className={homeStyles.causeCard} href={cause.href} key={cause.name}>
                    <img src={cause.image} alt="" aria-hidden="true" loading="lazy" />
                    <span className={homeStyles.causeNumber}>0{i + 1}</span>
                    <strong>{cause.name}</strong>
                    <small>{cause.label}</small>
                    <b aria-hidden="true">↗</b>
                  </Link>
                ))}
              </div>
            </div>
          </section>
          <section className={`ga-section ${homeStyles.campaigns}`} id="chien-dich">
            <div className="ga-container">
              <div className="ga-section-heading">
                <div>
                  <p className="ga-kicker">02 / CÙNG NHAU HÀNH ĐỘNG</p>
                  <h2>
                    Những câu chuyện
                    <br />
                    <em>cần bạn chung tay.</em>
                  </h2>
                </div>
                <div>
                  <p>
                    Những câu chuyện có thật về giáo dục, sức khỏe và hành trình phục hồi tại Việt
                    Nam. Tư liệu được biên tập ngắn gọn từ các nguồn công khai.
                  </p>
                  <Link className="ga-text-link" href="/chien-dich">
                    Xem các chiến dịch Give-AID <span>↗</span>
                  </Link>
                </div>
              </div>
              <div className={homeStyles.storiesGrid} id="stories">
                {stories.map((story, i) => (
                  <article className={homeStyles.storyCard} id={story.id} key={story.id}>
                    <a
                      className={homeStyles.storyCardImage}
                      href={story.source}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={story.sourceLabel}
                    >
                      <img src={story.image} alt={story.alt} loading="lazy" />
                      <span>{story.category}</span>
                    </a>
                    <div className={homeStyles.storyCardBody}>
                      <p className={homeStyles.storyPlace}>
                        {story.place} <span>0{i + 1}</span>
                      </p>
                      <h3>{story.title}</h3>
                      <p>{story.summary}</p>
                      <small>Ảnh: {story.credit}</small>
                      <a
                        className="ga-text-link"
                        href={story.source}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {story.sourceLabel} <span>↗</span>
                      </a>
                    </div>
                  </article>
                ))}
              </div>
              <p className={homeStyles.storyNote}>
                Các bài viết này là câu chuyện tham khảo từ UNICEF, Liên Hợp Quốc và EU ECHO; không
                phải chiến dịch gây quỹ do Give-AID tổ chức.
              </p>
            </div>
          </section>
          <section className={homeStyles.homeAbout} id="ve-chung-toi">
            <div className={homeStyles.homeAboutCard}>
              <div
                className={homeStyles.homeAboutPhoto}
                role="img"
                aria-label="Những bàn tay cùng nhau hỗ trợ cộng đồng"
              >
                <span>CỘNG ĐỒNG · GIVE-AID</span>
              </div>
              <div className={homeStyles.homeAboutCopy}>
                <p className="ga-kicker">VỀ GIVE-AID</p>
                <h2>
                  Sự tử tế có thể
                  <br />
                  <em>lan xa hơn.</em>
                </h2>
                <p>
                  Give-AID là nơi kết nối người muốn giúp đỡ với các tổ chức và hoạt động vì cộng
                  đồng. Chúng mình tin rằng sự quan tâm, dù được trao đi bằng thời gian hay sự đóng
                  góp, đều có thể tạo nên ý nghĩa.
                </p>
                <Link className={homeStyles.homeAboutLink} href="/cach-tham-gia">
                  Tìm hiểu cách tham gia <span aria-hidden="true">↗</span>
                </Link>
                <span className={homeStyles.homeAboutIndex} aria-hidden="true">
                  01
                </span>
              </div>
            </div>
          </section>
          <section className={homeStyles.moments} aria-labelledby="moments-title">
            <div className="ga-container">
              <div className={homeStyles.momentsHeading}>
                <div>
                  <p className="ga-kicker">NHỮNG KHOẢNH KHẮC SẺ CHIA</p>
                  <h2 id="moments-title">
                    Cùng nhau tạo nên
                    <br />
                    <em>những điều tốt đẹp.</em>
                  </h2>
                </div>
                <p>Mỗi sự quan tâm đều góp phần gắn kết cộng đồng và mở ra những khởi đầu mới.</p>
              </div>
              <div className={homeStyles.momentsGrid}>
                {moments.map((moment, index) => (
                  <figure key={moment.src}>
                    <img src={moment.src} alt={moment.alt} loading="lazy" />
                    <figcaption>{moment.label} <span>{String(index + 1).padStart(2, "0")}</span></figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </section>

          <section className="ga-join">
            <div className="ga-container ga-join-inner">
              <div>
                <p className="ga-kicker">MỘT CỘNG ĐỒNG, NHIỀU TẤM LÒNG</p>
                <h2>
                  Hành trình sẻ chia
                  <br />
                  <em>bắt đầu từ bạn.</em>
                </h2>
              </div>
              <JoinButton className="ga-button ga-button-light">
                Tham gia Give-AID <span>↗</span>
              </JoinButton>
            </div>
          </section>
        </main>
      </div>
    </LocalizedTree>
  );
}
