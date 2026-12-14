"use client";

import SelectDropdown from "../../../components/dropdown/SelectDropdown";

const options = [
  { value: "createdAt_desc", label: "최신순" },
  { value: "likeCount_desc", label: "좋아요순" },
];

export default function ProjectSortDropdown({ value, onChange }) {
  return <SelectDropdown label="프로젝트 정렬" options={options} value={value} onChange={onChange} />;
}
