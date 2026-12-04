// @vitest-environment jsdom
import {describe,it,expect} from 'vitest';
import {logAction,diagnosticSnapshot,clearDiagnosticEvents} from '../../packages/ui/final-diagnostics';
describe('v1.1.0 bounded technical diagnostics',()=>{
 it('reports partial scans accurately while omitting credentials, IDs and error strings',()=>{
  const owner={};logAction(owner,'scan-all',{status:'partial',discovered:5,completed:5,succeeded:4,failed:1,skipped:0,warnings:['private-secret'],accessToken:'private-secret',conversationId:'private-secret'},{url:'private-secret'},performance.now());
  const report=diagnosticSnapshot(owner,{});expect(report.events[0]).toMatchObject({category:'scan',outcome:'partial',scan:{discovered:5,completed:5,succeeded:4,failed:1,skipped:0},warningCount:1});expect(JSON.stringify(report)).not.toContain('private-secret');
 });
 it('keeps only 240 events, bounds numeric counts and clears diagnostics independently',()=>{
  const owner={};for(let i=0;i<250;i++)logAction(owner,'compact-cache',{conversations:Infinity,repairedRows:-9,bytesBefore:3e10,bytesAfter:123},null,performance.now());
  const report=diagnosticSnapshot(owner,{});expect(report.events).toHaveLength(240);expect(report.events[0].cache).toEqual({conversations:0,repairedRows:0,bytesBefore:1e9,bytesAfter:123});clearDiagnosticEvents(owner);expect(diagnosticSnapshot(owner,{}).events).toEqual([]);
 });
});
