# 03 — Thiết kế database (PostgreSQL)

> **Ghi chú triển khai:** schema thực tế nằm ở `apps/api/prisma/schema.prisma` và `prisma/migrations`. Các điểm khác so với bản thiết kế dưới đây:
>
> - Khóa chính là `uuid` do Prisma sinh (v4). Tiền lưu kiểu `integer` (VND; giới hạn 2,1 tỷ là đủ cho phí kết nối và học phí). `orders.order_code` là số tự tăng, dùng làm mã đơn PayOS và làm nội dung chuyển khoản.
> - Khu vực: dùng bảng `provinces`, `wards` và `tutor_service_areas(tutor_id, ward_code)`. Không có các extension `cube`, `earthdistance` hay `unaccent`.
> - Chống trùng lịch gia sư: exclusion constraint `lesson_sessions_no_overlap` trên `tsrange(starts_at, ends_at)` (dùng `btree_gist`). Dùng `tsrange` vì `tstzrange` không IMMUTABLE trong index. Constraint này chỉ áp dụng cho buổi học còn hiệu lực.
> - Không có bảng `outbox_events`. Bảng `notifications` (có cột `emailed_at`) đóng vai trò outbox. Session đăng nhập lưu trong `auth_sessions`, mã OTP lưu trong `otp_codes`.
> - Chỉ số gia sư (điểm trung bình, số buổi, tỉ lệ hủy, thời gian phản hồi) được tính sẵn vào `tutor_profiles`. Điểm hiển thị dùng trung bình Bayes (prior 4,2, trọng số 5).


Quy ước:
- Khóa chính `id uuid` (UUIDv7, sắp xếp được theo thời gian).
- Mọi bảng đều có `created_at`, `updated_at` (`timestamptz`). Bảng nào cần soft delete thì có thêm `deleted_at`.
- Tiền dùng `bigint` (VND). Enum định nghĩa bằng Postgres enum hoặc `text` + CHECK.
- Extensions: `unaccent`, `pg_trgm`, `btree_gist`, `cube` + `earthdistance`, (sau này) `vector`.

## 1. Sơ đồ quan hệ chính

```
users ─┬─< user_roles
       ├─< auth_identities, refresh_tokens
       ├── tutor_profiles ─┬─< tutor_subjects >── subjects, grade_levels
       │                   ├─< tutor_goal_tags >── goal_tags
       │                   ├─< tutor_availability
       │                   └─< tutor_credentials ─< credential_files >── files
       └─< student_guardians >── student_profiles

learning_requests ─┬─< match_suggestions >── tutor_profiles
 (student, subject)└─< request_applications >── tutor_profiles
                              │ accepted
                              ▼
                        engagements ─┬─< engagement_schedules
                        (lớp học)    ├─< lesson_sessions
                                     ├─< reviews
                                     ├─< orders ─< payment_transactions
                                     └─< disputes

conversations ─< conversation_participants, messages
notifications, reports, audit_logs, outbox_events
```

## 2. Định danh và tài khoản

```sql
users (
  id uuid pk,
  phone text unique,                 -- E.164, kênh chính tại VN
  email citext unique null,
  password_hash text null,           -- argon2id; null nếu chỉ dùng Google
  full_name text not null,
  avatar_file_id uuid null -> files,
  gender text null,
  status text not null default 'active',   -- active | locked | deleted
  phone_verified_at timestamptz, email_verified_at timestamptz,
  last_login_at timestamptz,
  created_at, updated_at, deleted_at
)

user_roles (user_id -> users, role text, pk(user_id, role))
  -- PARENT | STUDENT | TUTOR | ADMIN | MODERATOR | SUPPORT

auth_identities (id, user_id -> users, provider text, provider_user_id text,
  unique(provider, provider_user_id))

refresh_tokens (id, user_id, token_hash text unique, family_id uuid,
  user_agent, ip inet, expires_at, revoked_at)

-- Học sinh: tách khỏi users vì trẻ nhỏ không cần tài khoản riêng
student_profiles (
  id uuid pk,
  full_name text, birth_year int null,
  grade_level_id -> grade_levels,
  school_name text null, learning_notes text null,   -- điểm yếu, mục tiêu (riêng tư)
  account_user_id uuid null unique -> users,          -- khi học sinh có tài khoản riêng
  consent_given_by uuid null -> users, consent_at timestamptz null,  -- đồng ý của phụ huynh (NĐ 13)
  created_at, updated_at, deleted_at
)

student_guardians (
  student_id -> student_profiles, guardian_user_id -> users,
  relationship text,               -- parent | self | relative | other
  is_primary bool,
  pk(student_id, guardian_user_id)
)
```
Người học trưởng thành: có `student_profiles.account_user_id = user.id` và `student_guardians(relationship='self')`.

## 3. Danh mục (catalog)

```sql
subjects     (id, code unique, name, category, sort_order, is_active)
grade_levels (id, code unique, name, sort_order)   -- lop_1..lop_12, dai_hoc, nguoi_di_lam
goal_tags    (id, code unique, name)               -- mat_goc, nang_cao, on_thi_vao_10, thpt_qg, hsg, ielts...
provinces    (code pk, name, version)
wards        (code pk, province_code -> provinces, name, lat, lng, version)
```

## 4. Gia sư

```sql
tutor_profiles (
  user_id uuid pk -> users,
  slug text unique,                         -- URL SEO: /gia-su/nguyen-van-a-8f3k
  headline text, bio text,
  tutor_type text,                          -- university_student | teacher | professional | other
  education_summary text,                   -- "SV năm 3 ĐH Sư phạm HN – Toán"
  years_experience int,
  teaching_modes text[],                    -- {online, offline}
  hourly_rate_min bigint, hourly_rate_max bigint,
  province_code -> provinces, ward_code -> wards null,
  lat double precision, lng double precision, travel_radius_km int,
  status text not null default 'draft',     -- draft | pending_review | approved | rejected | suspended
  rejection_reason text null,
  is_accepting_students bool default true,
  -- số liệu denormalized, cập nhật qua event, dùng cho tìm kiếm và matching:
  rating_avg numeric(3,2), rating_count int, bayesian_rating numeric(3,2),
  completed_sessions_count int, active_students_count int,
  response_rate numeric(4,3), median_response_minutes int,
  verified_badges text[],                   -- {identity, degree, student_card, teaching_cert}
  search_text text,                         -- unaccent(lower(name + headline + subjects...))
  approved_at, created_at, updated_at
)
  index gin(search_text gin_trgm_ops)
  index (status, province_code) where status = 'approved'

tutor_subjects (
  id, tutor_id -> tutor_profiles, subject_id, grade_level_id,
  hourly_rate bigint null,                  -- ghi đè học phí chung
  unique(tutor_id, subject_id, grade_level_id)
)  index (subject_id, grade_level_id)

tutor_goal_tags (tutor_id, goal_tag_id, pk(...))

tutor_availability (
  id, tutor_id, day_of_week smallint,       -- 0=CN..6=T7
  start_minute smallint, end_minute smallint,  -- phút trong ngày, giờ VN
  check (start_minute < end_minute)
)

tutor_credentials (
  id, tutor_id,
  type text,              -- identity | degree | student_card | teaching_cert | language_cert | transcript
  title text, issuer text, issued_year int, score text null,   -- ví dụ IELTS 8.0
  status text,            -- pending | verified | rejected | expired
  reviewed_by -> users null, reviewed_at, reject_reason,
  is_public bool,         -- hiển thị badge công khai hay không
  created_at, updated_at
)

credential_files (credential_id, file_id, pk(...))

files (
  id, owner_user_id, bucket text, object_key text unique,
  mime_type, size_bytes bigint, sha256 text,
  visibility text,        -- public | private
  purpose text,           -- avatar | verification | message_attachment
  purge_after timestamptz null,   -- tự xóa ảnh CCCD sau khi duyệt
  created_at, deleted_at
)
```

## 5. Nhu cầu và ghép nối

```sql
learning_requests (
  id, created_by -> users, student_id -> student_profiles,
  subject_id, grade_level_id, goal_tag_ids uuid[],
  description text,
  mode text,                         -- online | offline | either
  province_code, ward_code null, lat, lng,
  address_detail text null,          -- riêng tư, chỉ lộ cho gia sư sau khi đặt học thử
  budget_min bigint, budget_max bigint,      -- VND / giờ
  sessions_per_week smallint, session_minutes smallint,
  preferred_slots jsonb,             -- [{dow, start_minute, end_minute}]
  tutor_gender_pref text null, tutor_type_pref text[] null,
  start_date date null,
  status text,                       -- open | matched | closed | expired | cancelled
  expires_at timestamptz,
  created_at, updated_at
)  index (status, subject_id, grade_level_id, province_code)

match_suggestions (
  id, request_id, tutor_id,
  score numeric, rank int,
  score_breakdown jsonb,     -- {subject:1, schedule:0.8, budget:0.6, distance:0.9, rating:0.7, ...}
  reasons jsonb,             -- ["Dạy Toán lớp 9 – 3 năm", "Rảnh tối T3, T5", ...]
  algorithm_version text,
  shown_at, clicked_at, invited_at,   -- tín hiệu phản hồi để cải thiện thuật toán
  unique(request_id, tutor_id, algorithm_version)
)

request_applications (
  id, request_id, tutor_id,
  origin text,               -- tutor_applied | parent_invited | admin_proposed | direct_booking
  message text, proposed_hourly_rate bigint,
  status text,               -- pending | accepted | declined | withdrawn | expired
  responded_at, created_at,
  unique(request_id, tutor_id)
)
```
"Đặt gia sư trực tiếp" từ trang hồ sơ = tạo `learning_request` kèm `request_application(origin='direct_booking')`. Nhờ vậy chỉ cần **một luồng duy nhất** từ đây trở đi.

## 6. Lớp học và buổi học

```sql
engagements (                -- "lớp": 1 gia sư × 1 học sinh × 1 môn
  id, request_id, application_id unique,
  tutor_id, student_id, payer_user_id,
  subject_id, grade_level_id, mode,
  hourly_rate bigint, session_minutes smallint,
  status text,               -- trial_scheduled | trial_completed | active | paused | ended | cancelled
  trial_outcome text null,   -- continue | not_continue
  trial_feedback text null,
  contact_revealed_at timestamptz null,
  started_at, ended_at, end_reason text,
  created_at, updated_at
)

engagement_schedules (
  id, engagement_id, day_of_week, start_minute, duration_minutes,
  effective_from date, effective_to date null
)

lesson_sessions (
  id, engagement_id, tutor_id, student_id,
  is_trial bool,
  starts_at timestamptz, ends_at timestamptz,
  status text,      -- scheduled | completed | cancelled | no_show_tutor | no_show_student | disputed
  cancelled_by -> users null, cancel_reason text, cancelled_at,
  meeting_url text null, location_note text null,
  -- nhật ký buổi học (dữ liệu nền cho báo cáo và AI sau này)
  tutor_summary text, topics_covered text[], homework text, student_engagement smallint null,
  completed_at, parent_confirmed_at, auto_confirmed_at,
  created_at, updated_at,
  EXCLUDE USING gist (tutor_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
    WHERE (status IN ('scheduled','completed'))
)  index (engagement_id, starts_at), index (tutor_id, starts_at)
```

## 7. Nhắn tin

```sql
conversations (id, kind text,   -- request | engagement | support
  request_id null, engagement_id null, last_message_at, created_at)

conversation_participants (conversation_id, user_id, last_read_at, muted bool, pk(...))

messages (
  id, conversation_id, sender_id,
  body text, attachment_file_ids uuid[],
  flags text[],              -- {contact_info_detected}
  created_at, edited_at, deleted_at
)  index (conversation_id, created_at desc)
```

## 8. Đánh giá, an toàn, khiếu nại

```sql
reviews (
  id, engagement_id, tutor_id, author_user_id,
  rating smallint check (1..5),
  criteria jsonb,            -- {expertise, punctuality, communication, progress}
  comment text, tutor_reply text, tutor_replied_at,
  status text,               -- published | hidden | pending_moderation
  created_at, updated_at,
  unique(engagement_id, author_user_id)
)

reports (id, reporter_id, target_type, target_id, reason, details,
  status, handled_by, resolution, created_at, resolved_at)

disputes (
  id, engagement_id, session_id null, opened_by,
  type text,                 -- no_show | quality | payment | behavior | other
  description, status,       -- open | investigating | resolved | rejected
  resolution text, resolved_by, resolved_at, created_at
)
```

## 9. Thanh toán (MVP: phí kết nối)

```sql
orders (
  id, code text unique,      -- mã đơn hiển thị, dùng làm nội dung chuyển khoản
  payer_user_id, type text,  -- connection_fee | subscription | (sau) lesson_package
  engagement_id null,
  amount bigint, currency text default 'VND',
  status text,               -- pending | paid | failed | cancelled | refunded | partially_refunded
  due_at, paid_at, created_at, updated_at
)

payment_transactions (
  id, order_id, provider text, provider_txn_id text,
  amount bigint, status text, raw_payload jsonb, created_at,
  unique(provider, provider_txn_id)            -- webhook idempotent
)

refunds (id, order_id, amount, reason, status, approved_by, created_at)

pricing_rules (id, type, params jsonb, effective_from, effective_to)
  -- ví dụ: connection_fee = 30% học phí 4 tuần đầu, tối thiểu X, tối đa Y; cấu hình được, không hard-code
```

## 10. Hạ tầng hệ thống

```sql
notifications (id, user_id, type, payload jsonb, read_at, created_at)
  index (user_id, created_at desc)
notification_preferences (user_id, channel, type, enabled, pk(...))
audit_logs (id, actor_id, action, entity_type, entity_id, before jsonb, after jsonb, ip, created_at)
outbox_events (id, type, aggregate_id, payload jsonb, created_at, processed_at, attempts)
```

## 11. Các ràng buộc nghiệp vụ được đảm bảo ở tầng DB

| Quy tắc | Cơ chế |
|---|---|
| Gia sư không bị trùng 2 buổi học | Exclusion constraint trên `lesson_sessions` |
| Mỗi gia sư chỉ ứng tuyển 1 lần cho 1 nhu cầu | `unique(request_id, tutor_id)` |
| Mỗi ứng tuyển tạo tối đa 1 lớp | `engagements.application_id unique` |
| Webhook thanh toán không bị xử lý 2 lần | `unique(provider, provider_txn_id)` |
| Mỗi người chỉ đánh giá 1 lần cho 1 lớp | `unique(engagement_id, author_user_id)` |
| Chỉ gia sư `approved` xuất hiện trong tìm kiếm | Partial index + điều kiện query + test |
