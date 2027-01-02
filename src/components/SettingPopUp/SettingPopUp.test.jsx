import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import SettingPopUp from './SettingPopUp'
import useSettingStore from '../../store/useSettingStore'

vi.mock('../../hooks/useStopSwiper', () => ({
  default: () => ({}),
}))

vi.mock('../../api/track', () => ({
  default: vi.fn(),
}))

vi.mock('sweetalert2', () => ({
  default: { fire: vi.fn() },
}))

describe('SettingPopUp', () => {
  beforeEach(() => {
    useSettingStore.setState({ userName: null, enterYear: null })
  })

  it('설정 창에서 학번 목록을 열어 27학번을 고르면 선택되고 저장된다', () => {
    // Given: 설정 창이 열려 있다
    const { container } = render(<SettingPopUp settingOn={true} />)

    // When: 학번 목록을 열어 27학번을 고르고 이름을 입력해 저장한다
    const yearSelect = container.querySelector('#input-number')
    fireEvent.click(yearSelect)
    const option27 = screen.getByText('27학번')
    fireEvent.click(option27)

    // Then: 27학번이 선택되어 표시된다
    expect(yearSelect.querySelector('span')).toHaveTextContent('27학번')

    fireEvent.input(screen.getByPlaceholderText('이름'), { target: { value: '신입생' } })
    fireEvent.click(screen.getByRole('button', { name: /저장/ }))

    // Then: 스토어에 27학번과 이름이 저장된다
    expect(useSettingStore.getState().enterYear).toBe(27)
    expect(useSettingStore.getState().userName).toBe('신입생')
  })
})
