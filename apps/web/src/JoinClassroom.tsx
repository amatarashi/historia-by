import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, call, type StudentGroup } from './api';
import { Loading, Notice } from './App';

export default function JoinClassroom({invite,done}:{invite:string;done:()=>void}){
  const cache=useQueryClient();
  const group=useQuery({queryKey:['classroom','invite',invite],staleTime:0,
    queryFn:({signal})=>call<StudentGroup&{teacher:string}>('student.invite',{invite},signal)});
  const join=useMutation({mutationFn:(name:string)=>call('student.join',{invite,name}),
    onSuccess:async()=>{await cache.invalidateQueries({queryKey:['session']});done();}});
  const error=join.error??group.error;
  const unavailable=error instanceof ApiError&&(error.code==='not_found'||(!join.error&&error.code==='invalid'));
  return <><h1 className="page-title">Вступить в группу</h1>
    {group.isLoading&&<Loading/>}
    {unavailable?<p className="notice" role="alert">Приглашение недействительно. Попросите учителя прислать новую ссылку.</p>:
      error&&<Notice error={error}/>}
    {group.data&&!group.error&&!unavailable&&<form className="editor" onSubmit={event=>{
      event.preventDefault();join.mutate(String(new FormData(event.currentTarget).get('name')).trim());
    }}>
      <h2>{group.data.grade} класс · {group.data.teacher}</h2>
      <p className="intro">Учитель увидит указанное вами имя и результаты тестов, начатых после вступления.</p>
      <label>Имя и фамилия<input name="name" autoComplete="name" maxLength={100} required/></label>
      <button className="btn accent" disabled={join.isPending}>Вступить</button>
    </form>}
  </>;
}
