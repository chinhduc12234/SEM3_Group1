"use client";

import { toast } from "@/shared/ui/feedback";
import Link from "next/link";
import { useState } from "react";
import { FeedPostForm } from "@/features/public-site/feed/FeedDialogs";
import { feedDate, feedPath, imagePath, useFeedPages, type Post } from "@/features/public-site/feed/feedApi";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { useWorkspace } from "../WorkspaceContext";
import { WorkspaceEmpty, WorkspaceIcon, WorkspaceLoading } from "../components/WorkspaceUI";
import styles from "./WorkspaceFeedScreen.module.css";

export default function WorkspaceFeedScreen() {
  const { data } = useWorkspace();
  const { t } = useLocale();

  if (!data.roles.includes("OWNER")) {
    return <p className="notice error" role="alert">{t("Chỉ chủ tổ chức có thể dùng trang này.")}</p>;
  }
  return <PublisherWorkspace key={data.id} id={data.id} name={data.profile.displayName || data.legalName} />;
}

function PublisherWorkspace({ id, name }: { id: string; name: string }) {
  const { t } = useLocale();
  const [revision, setRevision] = useState(0);
  return <div className={styles.page}>
    <header data-ui="hero" className={styles.banner}>
      <div>
        <h1>{t("Bảng tin")}</h1>
        <p>{t("Chia sẻ hoạt động và tin mới của tổ chức với cộng đồng Give-AID.")}</p>
      </div>
      <Link className="secondary" href="/bang-tin">
        {t("Xem bảng tin công khai")} <WorkspaceIcon name="arrow" />
      </Link>
    </header>

    <div className={styles.columns}>
      <section data-ui="surface" className={styles.panel} aria-labelledby="workspace-feed-write">
        <h2 id="workspace-feed-write">{t("Soạn bài viết")}</h2>
        <div data-ui="publisher" className={styles.publisher}>
          <span className={styles.avatar}><WorkspaceIcon name="building" /></span>
          <div>
            <strong translate="no">{name}</strong>
            <small>{t("Bài viết sẽ hiển thị công khai.")}</small>
          </div>
        </div>
        <FeedPostForm publishers={[{ id, legalName: name }]} onPublish={() => {
          setRevision((value) => value + 1);
          toast.success("Đã đăng bài trên Bảng tin.");
        }} />
      </section>

      <PublishedPosts key={revision} organizationId={id} />
    </div>
  </div>;
}

function PublishedPosts({ organizationId }: { organizationId: string }) {
  const { t, locale } = useLocale();
  const posts = useFeedPages<Post>(`${feedPath}?organizationId=${encodeURIComponent(organizationId)}`);
  return <section data-ui="surface" className={styles.panel} aria-labelledby="workspace-feed-published">
    <h2 id="workspace-feed-published">{t("Bài đã đăng")}</h2>
    {posts.loading && <WorkspaceLoading>{t("Đang tải…")}</WorkspaceLoading>}
    {posts.error && <div className="notice error" role="alert">
      {t(posts.error)}{" "}
      <button type="button" className="quiet" onClick={() => void posts.load(posts.failedPage)}>{t("Thử lại")}</button>
    </div>}
    {!posts.loading && !posts.error && posts.items.length === 0 &&
      <WorkspaceEmpty title={t("Tổ chức chưa có bài viết.")} icon="file" compact />}
    {posts.items.length > 0 && <ul className={styles.posts}>
      {posts.items.map((post) => <li key={post.id}>
        <article className={styles.post}>
          {post.imageCount > 0 && <img src={imagePath(post.id, 0)} loading="lazy" alt="" />}
          <div>
            <time dateTime={post.publishedAt}>{feedDate(post.publishedAt, locale)}</time>
            <p translate="no" className={styles.excerpt}>{post.body}</p>
          </div>
        </article>
      </li>)}
    </ul>}
    {posts.hasMore && !posts.error && <button type="button" className="secondary" disabled={posts.loading}
      onClick={() => void posts.load(posts.page + 1)}>{t("Xem thêm bài viết")}</button>}
  </section>;
}
