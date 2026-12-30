import { Navigate, useLocation } from "react-router";

/** 로그인 뒤 보던 주소로 돌아오게 담아 로그인 화면으로 보낸다. */
export default function LoginRedirect() {
  const { pathname, search, hash } = useLocation();
  const redirect = encodeURIComponent(`${pathname}${search}${hash}`);
  return <Navigate to={`/login?redirect=${redirect}`} replace />;
}
